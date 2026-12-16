import { randomBytes } from "crypto";
import { prisma } from "./db";
import { badRequest } from "./errors";
import { downtimeMinutes, filterBotsFor, statusData } from "./pulse";
import { audit } from "./wave5";

// Batch three reports: search keywords from referrer data, engagement
// events from the tracker, monthly first-visit cohorts and the public
// status page. Tracker event names for engagement are reserved; the
// ingestion layer strips every property it does not recognise for them.

function periodDays(query: URLSearchParams, fallback = 30) {
  const days = Number(query.get("days") || fallback);
  return [7, 30, 90].includes(days) ? days : fallback;
}

async function botClause(websiteId: string) {
  return (await filterBotsFor(websiteId)) ? "AND s.is_bot = false" : "";
}

const pct = (part: number, whole: number) =>
  whole ? Math.round((part / whole) * 1000) / 10 : 0;

// ---------- Search keywords ----------

// Query parameter each engine puts the typed words in, when it sends a
// referrer at all. Most large engines strip it, which is the main limit
// of this report and is stated on the screen.
const SEARCH_ENGINES: { name: string; hosts: RegExp; params: string[] }[] = [
  { name: "Google", hosts: /(^|\.)google\.[a-z.]+$/, params: ["q"] },
  { name: "Bing", hosts: /(^|\.)bing\.com$/, params: ["q"] },
  { name: "DuckDuckGo", hosts: /(^|\.)duckduckgo\.com$/, params: ["q"] },
  { name: "Yahoo", hosts: /(^|\.)search\.yahoo\.[a-z.]+$/, params: ["p", "q"] },
  { name: "Brave Search", hosts: /(^|\.)search\.brave\.com$/, params: ["q"] },
  { name: "Ecosia", hosts: /(^|\.)ecosia\.org$/, params: ["q"] },
  { name: "Mojeek", hosts: /(^|\.)mojeek\.com$/, params: ["q"] },
  { name: "Yandex", hosts: /(^|\.)yandex\.[a-z.]+$/, params: ["text"] },
  { name: "Baidu", hosts: /(^|\.)baidu\.com$/, params: ["wd", "word"] },
  { name: "Naver", hosts: /(^|\.)search\.naver\.com$/, params: ["query"] },
  { name: "Startpage", hosts: /(^|\.)startpage\.com$/, params: ["query", "q"] },
  { name: "Qwant", hosts: /(^|\.)qwant\.com$/, params: ["q"] },
  { name: "Kagi", hosts: /(^|\.)kagi\.com$/, params: ["q"] },
  { name: "AOL", hosts: /(^|\.)search\.aol\.[a-z.]+$/, params: ["q"] },
];

export function searchEngineFor(domain: string | null) {
  if (!domain) return null;
  const host = domain.toLowerCase().replace(/^www\./, "");
  return SEARCH_ENGINES.find((engine) => engine.hosts.test(host)) || null;
}

export function keywordFromReferrer(domain: string | null, query: string | null) {
  const engine = searchEngineFor(domain);
  if (!engine || !query) return null;
  const params = new URLSearchParams(query.startsWith("?") ? query.slice(1) : query);
  for (const name of engine.params) {
    const value = (params.get(name) || "").replace(/\s+/g, " ").trim().slice(0, 200);
    if (value) return value;
  }
  return null;
}

export async function searchKeywordsReport(websiteId: string, query: URLSearchParams) {
  const days = periodDays(query);
  const end = new Date();
  const start = new Date(end.getTime() - days * 86400000);
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT e.referrer_domain, e.referrer_query, e.url_path,
            e.session_id::text AS session_id, e.visit_id::text AS visit_id
     FROM website_event e JOIN session s ON s.id = e.session_id
     WHERE e.website_id = $1::uuid AND e.event_type = 1
       AND e.created_at >= $2 AND e.created_at <= $3
       AND e.referrer_domain IS NOT NULL
       ${await botClause(websiteId)}
     ORDER BY e.created_at DESC LIMIT 20000`,
    websiteId, start, end,
  );
  const totals = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT COUNT(*)::bigint AS pageviews
     FROM website_event e JOIN session s ON s.id = e.session_id
     WHERE e.website_id = $1::uuid AND e.event_type = 1
       AND e.created_at >= $2 AND e.created_at <= $3
       ${await botClause(websiteId)}`,
    websiteId, start, end,
  );

  type KeywordRow = {
    keyword: string; engines: Set<string>; visits: Set<string>;
    visitors: Set<string>; landings: Map<string, number>; views: number;
  };
  const keywords = new Map<string, KeywordRow>();
  const engines = new Map<string, { visits: Set<string>; withKeyword: Set<string> }>();
  const searchVisits = new Set<string>();
  const keywordVisits = new Set<string>();
  let searchViews = 0;

  for (const row of rows) {
    const domain = String(row.referrer_domain || "");
    const engine = searchEngineFor(domain);
    if (!engine) continue;
    searchViews += 1;
    const visit = String(row.visit_id);
    searchVisits.add(visit);
    if (!engines.has(engine.name)) {
      engines.set(engine.name, { visits: new Set(), withKeyword: new Set() });
    }
    engines.get(engine.name)?.visits.add(visit);
    const keyword = keywordFromReferrer(domain, row.referrer_query as string | null);
    if (!keyword) continue;
    keywordVisits.add(visit);
    engines.get(engine.name)?.withKeyword.add(visit);
    const key = keyword.toLowerCase();
    if (!keywords.has(key)) {
      keywords.set(key, {
        keyword, engines: new Set(), visits: new Set(),
        visitors: new Set(), landings: new Map(), views: 0,
      });
    }
    const entry = keywords.get(key) as KeywordRow;
    entry.engines.add(engine.name);
    entry.visits.add(visit);
    entry.visitors.add(String(row.session_id));
    entry.views += 1;
    const path = String(row.url_path || "/");
    entry.landings.set(path, (entry.landings.get(path) || 0) + 1);
  }

  return {
    days,
    totalPageviews: Number(totals[0].pageviews),
    searchViews,
    searchVisits: searchVisits.size,
    keywordVisits: keywordVisits.size,
    notProvidedVisits: searchVisits.size - keywordVisits.size,
    keywordSharePct: pct(keywordVisits.size, searchVisits.size),
    truncated: rows.length >= 20000,
    engines: [...engines.entries()]
      .map(([name, value]) => ({
        name, visits: value.visits.size, withKeyword: value.withKeyword.size,
        keywordSharePct: pct(value.withKeyword.size, value.visits.size),
      }))
      .sort((a, b) => b.visits - a.visits),
    keywords: [...keywords.values()]
      .map((entry) => ({
        keyword: entry.keyword,
        engines: [...entry.engines],
        visits: entry.visits.size,
        visitors: entry.visitors.size,
        views: entry.views,
        sharePct: pct(entry.visits.size, keywordVisits.size),
        landings: [...entry.landings.entries()]
          .map(([path, views]) => ({ path, views }))
          .sort((a, b) => b.views - a.views).slice(0, 3),
      }))
      .sort((a, b) => b.visits - a.visits || b.views - a.views)
      .slice(0, 100),
    limits: [
      "Most large search engines do not send the typed words in the referrer, so those visits count as not provided.",
      "Only visits whose referrer reached Pulse can appear here. Apps, privacy settings and referrer policies can remove it.",
      "This is not a Search Console connection. It shows no impressions, positions or clicks that did not become a visit.",
      "Campaign term tags are not mixed in. Those live on the UTM screen.",
    ],
  };
}

// ---------- Engagement: scroll, outbound, downloads, forms ----------

export const ENGAGEMENT_EVENTS = {
  pageTime: "page-time",
  scroll: "scroll-depth",
  outbound: "outbound-click",
  download: "file-download",
  form: "form-submit",
} as const;

export async function engagementReport(websiteId: string, query: URLSearchParams) {
  const days = periodDays(query);
  const end = new Date();
  const start = new Date(end.getTime() - days * 86400000);
  const clause = await botClause(websiteId);
  const where = `WHERE e.website_id = $1::uuid AND e.event_type = 2
      AND e.created_at >= $2 AND e.created_at <= $3 ${clause}`;

  const [pageviews, scroll, outbound, downloads, forms, pageTime] = await Promise.all([
    prisma.$queryRawUnsafe<Record<string, unknown>[]>(
      `SELECT COUNT(*)::bigint AS pageviews,
              COUNT(DISTINCT e.visit_id)::bigint AS visits
       FROM website_event e JOIN session s ON s.id = e.session_id
       WHERE e.website_id = $1::uuid AND e.event_type = 1
         AND e.created_at >= $2 AND e.created_at <= $3 ${clause}`,
      websiteId, start, end,
    ),
    prisma.$queryRawUnsafe<Record<string, unknown>[]>(
      `SELECT url_path, COUNT(*)::bigint AS samples,
              COUNT(DISTINCT session_id)::bigint AS visitors,
              AVG(depth) AS avg_depth,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY depth) AS median_depth,
              COUNT(*) FILTER (WHERE depth >= 25)::bigint AS reach25,
              COUNT(*) FILTER (WHERE depth >= 50)::bigint AS reach50,
              COUNT(*) FILTER (WHERE depth >= 75)::bigint AS reach75,
              COUNT(*) FILTER (WHERE depth >= 90)::bigint AS reach90,
              COUNT(*) FILTER (WHERE depth >= 100)::bigint AS reach100
       FROM (
         SELECT e.url_path, e.session_id, MAX(d.number_value) AS depth
         FROM website_event e JOIN session s ON s.id = e.session_id
         JOIN event_data d ON d.website_event_id = e.id AND d.data_key = 'depth'
         ${where} AND e.event_name = 'scroll-depth'
         GROUP BY e.url_path, e.session_id, e.visit_id
       ) per_visit
       GROUP BY url_path ORDER BY samples DESC LIMIT 50`,
      websiteId, start, end,
    ),
    prisma.$queryRawUnsafe<Record<string, unknown>[]>(
      `SELECT dom.string_value AS domain, path.string_value AS path,
              COUNT(*)::bigint AS clicks,
              COUNT(DISTINCT e.session_id)::bigint AS visitors,
              COUNT(DISTINCT e.url_path)::bigint AS from_pages,
              MIN(e.url_path) AS example_from
       FROM website_event e JOIN session s ON s.id = e.session_id
       JOIN event_data dom ON dom.website_event_id = e.id AND dom.data_key = 'destinationDomain'
       LEFT JOIN event_data path ON path.website_event_id = e.id AND path.data_key = 'destinationPath'
       ${where} AND e.event_name = 'outbound-click'
       GROUP BY dom.string_value, path.string_value
       ORDER BY clicks DESC LIMIT 50`,
      websiteId, start, end,
    ),
    prisma.$queryRawUnsafe<Record<string, unknown>[]>(
      `SELECT file.string_value AS file_name, ext.string_value AS extension,
              dom.string_value AS domain,
              COUNT(*)::bigint AS downloads,
              COUNT(DISTINCT e.session_id)::bigint AS visitors,
              MIN(e.url_path) AS example_from
       FROM website_event e JOIN session s ON s.id = e.session_id
       JOIN event_data file ON file.website_event_id = e.id AND file.data_key = 'fileName'
       LEFT JOIN event_data ext ON ext.website_event_id = e.id AND ext.data_key = 'extension'
       LEFT JOIN event_data dom ON dom.website_event_id = e.id AND dom.data_key = 'destinationDomain'
       ${where} AND e.event_name = 'file-download'
       GROUP BY file.string_value, ext.string_value, dom.string_value
       ORDER BY downloads DESC LIMIT 50`,
      websiteId, start, end,
    ),
    prisma.$queryRawUnsafe<Record<string, unknown>[]>(
      `SELECT name.string_value AS form_name, action.string_value AS action_path,
              method.string_value AS method,
              COUNT(*)::bigint AS submissions,
              COUNT(DISTINCT e.session_id)::bigint AS visitors,
              AVG(fields.number_value) AS avg_fields,
              MIN(e.url_path) AS example_from
       FROM website_event e JOIN session s ON s.id = e.session_id
       JOIN event_data name ON name.website_event_id = e.id AND name.data_key = 'formName'
       LEFT JOIN event_data action ON action.website_event_id = e.id AND action.data_key = 'actionPath'
       LEFT JOIN event_data method ON method.website_event_id = e.id AND method.data_key = 'method'
       LEFT JOIN event_data fields ON fields.website_event_id = e.id AND fields.data_key = 'fieldCount'
       ${where} AND e.event_name = 'form-submit'
       GROUP BY name.string_value, action.string_value, method.string_value
       ORDER BY submissions DESC LIMIT 50`,
      websiteId, start, end,
    ),
    // Time on page. Each heartbeat carries the cumulative visible
    // seconds for one page view, so the reading for a page view is
    // the largest value stored for it, never a sum of heartbeats.
    prisma.$queryRawUnsafe<Record<string, unknown>[]>(
      `SELECT url_path, COUNT(*)::bigint AS samples,
              COUNT(DISTINCT session_id)::bigint AS visitors,
              AVG(seconds) AS avg_seconds,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY seconds) AS median_seconds,
              SUM(seconds) AS total_seconds
       FROM (
         SELECT e.url_path, e.session_id, MAX(sec.number_value) AS seconds
         FROM website_event e JOIN session s ON s.id = e.session_id
         JOIN event_data sec ON sec.website_event_id = e.id AND sec.data_key = 'seconds'
         LEFT JOIN event_data pv ON pv.website_event_id = e.id AND pv.data_key = 'pageViewId'
         ${where} AND e.event_name = 'page-time'
         GROUP BY e.url_path, e.session_id, e.visit_id,
                  COALESCE(pv.string_value, e.id::text)
       ) per_page_view
       GROUP BY url_path ORDER BY samples DESC LIMIT 50`,
      websiteId, start, end,
    ),
  ]);

  const totalPageviews = Number(pageviews[0].pageviews);
  const scrollRows = scroll.map((row) => {
    const samples = Number(row.samples);
    const reach = (value: unknown) => ({
      count: Number(value), pct: pct(Number(value), samples),
    });
    return {
      path: String(row.url_path || "/"), samples,
      visitors: Number(row.visitors),
      avgDepth: Math.round(Number(row.avg_depth || 0)),
      medianDepth: Math.round(Number(row.median_depth || 0)),
      reach25: reach(row.reach25), reach50: reach(row.reach50),
      reach75: reach(row.reach75), reach90: reach(row.reach90),
      reach100: reach(row.reach100),
    };
  });
  const scrollSamples = scrollRows.reduce((sum, row) => sum + row.samples, 0);
  const outboundRows = outbound.map((row) => ({
    domain: String(row.domain || ""), path: String(row.path || "/"),
    clicks: Number(row.clicks), visitors: Number(row.visitors),
    fromPages: Number(row.from_pages), exampleFrom: String(row.example_from || "/"),
  }));
  const downloadRows = downloads.map((row) => ({
    fileName: String(row.file_name || ""), extension: String(row.extension || ""),
    domain: row.domain ? String(row.domain) : null,
    downloads: Number(row.downloads), visitors: Number(row.visitors),
    exampleFrom: String(row.example_from || "/"),
  }));
  const formRows = forms.map((row) => ({
    formName: String(row.form_name || "Form"),
    actionPath: row.action_path ? String(row.action_path) : null,
    method: row.method ? String(row.method) : null,
    submissions: Number(row.submissions), visitors: Number(row.visitors),
    avgFields: row.avg_fields === null ? null : Math.round(Number(row.avg_fields) * 10) / 10,
    exampleFrom: String(row.example_from || "/"),
  }));

  const pageTimeRows = pageTime.map((row) => ({
    path: String(row.url_path || "/"),
    samples: Number(row.samples),
    visitors: Number(row.visitors),
    avgSeconds: Math.round(Number(row.avg_seconds || 0)),
    medianSeconds: Math.round(Number(row.median_seconds || 0)),
    totalSeconds: Math.round(Number(row.total_seconds || 0)),
  }));
  const pageTimeSamples = pageTimeRows.reduce(
    (sum, row) => sum + row.samples, 0);
  const pageTimeTotal = pageTimeRows.reduce(
    (sum, row) => sum + row.totalSeconds, 0);

  return {
    days,
    totalPageviews,
    visits: Number(pageviews[0].visits),
    totals: {
      scrollSamples,
      scrollCoveragePct: pct(scrollSamples, totalPageviews),
      outboundClicks: outboundRows.reduce((sum, row) => sum + row.clicks, 0),
      downloads: downloadRows.reduce((sum, row) => sum + row.downloads, 0),
      formSubmissions: formRows.reduce((sum, row) => sum + row.submissions, 0),
      pageTimeSamples,
      pageTimeCoveragePct: pct(pageTimeSamples, totalPageviews),
      avgPageSeconds: pageTimeSamples
        ? Math.round(pageTimeTotal / pageTimeSamples) : 0,
    },
    pageTime: pageTimeRows,
    scroll: scrollRows,
    outbound: outboundRows,
    downloads: downloadRows,
    forms: formRows,
    limits: [
      "Time on page counts visible time only, from a heartbeat every 15 seconds and a final reading when the page is hidden or left. It caps at one hour per page view, and a browser that kills the page can lose the last seconds.",
      "Scroll depth is the furthest point reached on a page, sent when the visitor leaves or hides the page. A browser that kills the page first can lose it.",
      "Outbound and download destinations keep the domain and path only. Query strings are dropped because they can carry tokens.",
      "Form tracking records the form name, action path, method and field count. Field names and field values are never sent.",
      "A form count is a submit event in the browser, not proof the server accepted it.",
      "Each part can be switched off on the tracker tag. See the notes under the tables.",
    ],
  };
}

// ---------- Monthly first-visit cohorts ----------

export async function monthlyCohortsReport(websiteId: string, query: URLSearchParams) {
  const requested = Number(query.get("months") || 12);
  const months = [6, 12, 24].includes(requested) ? requested : 12;
  const clause = await botClause(websiteId);
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `WITH visitor_events AS (
       SELECT CASE WHEN s.distinct_id IS NOT NULL AND s.distinct_id <> ''
                   THEN 'd:' || s.distinct_id ELSE 's:' || e.session_id::text END AS visitor_key,
              (s.distinct_id IS NOT NULL AND s.distinct_id <> '') AS identified,
              date_trunc('month', e.created_at) AS activity_month,
              e.created_at
       FROM website_event e JOIN session s ON s.id = e.session_id
       WHERE e.website_id = $1::uuid AND e.event_type = 1 ${clause}
     ), first_seen AS (
       SELECT visitor_key, bool_or(identified) AS identified,
              date_trunc('month', MIN(created_at)) AS cohort_month
       FROM visitor_events GROUP BY visitor_key
     )
     SELECT f.cohort_month, v.activity_month, f.identified,
            COUNT(DISTINCT f.visitor_key)::bigint AS visitors
     FROM first_seen f
     JOIN visitor_events v ON v.visitor_key = f.visitor_key
     WHERE f.cohort_month >= date_trunc('month', NOW()) - ($2::int - 1) * INTERVAL '1 month'
       AND v.activity_month >= f.cohort_month
       AND v.activity_month <= date_trunc('month', NOW())
     GROUP BY f.cohort_month, v.activity_month, f.identified
     ORDER BY f.cohort_month, v.activity_month`,
    websiteId, months,
  );

  const monthKey = (value: unknown) => {
    const date = new Date(value as Date);
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
  };
  const monthIndex = (key: string) => {
    const [year, month] = key.split("-").map(Number);
    return year * 12 + month - 1;
  };
  const now = new Date();
  const currentKey = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const currentIndex = monthIndex(currentKey);

  type Cohort = {
    month: string; size: number; identified: number;
    activity: Map<number, number>;
  };
  const cohorts = new Map<string, Cohort>();
  for (let offset = months - 1; offset >= 0; offset--) {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1));
    const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
    cohorts.set(key, { month: key, size: 0, identified: 0, activity: new Map() });
  }
  for (const row of rows) {
    const cohortMonth = monthKey(row.cohort_month);
    const entry = cohorts.get(cohortMonth);
    if (!entry) continue;
    const offset = monthIndex(monthKey(row.activity_month)) - monthIndex(cohortMonth);
    const visitors = Number(row.visitors);
    entry.activity.set(offset, (entry.activity.get(offset) || 0) + visitors);
    if (offset === 0) {
      entry.size += visitors;
      if (row.identified) entry.identified += visitors;
    }
  }
  const list = [...cohorts.values()];
  const maxOffset = Math.min(months - 1, 23);
  const total = list.reduce((sum, row) => sum + row.size, 0);
  const identified = list.reduce((sum, row) => sum + row.identified, 0);
  const month1Base = list.filter((row) => monthIndex(row.month) < currentIndex);
  const month1Size = month1Base.reduce((sum, row) => sum + row.size, 0);
  const month1Returned = month1Base.reduce(
    (sum, row) => sum + (row.activity.get(1) || 0), 0);

  return {
    months,
    totalVisitors: total,
    identifiedVisitors: identified,
    identifiedSharePct: pct(identified, total),
    month1ReturnPct: pct(month1Returned, month1Size),
    month1Returned,
    month1Base: month1Size,
    maxOffset,
    cohorts: list.map((row) => ({
      month: row.month,
      size: row.size,
      identified: row.identified,
      identifiedSharePct: pct(row.identified, row.size),
      values: Array.from({ length: maxOffset + 1 }, (_, offset) => {
        const observable = monthIndex(row.month) + offset <= currentIndex;
        const visitors = row.activity.get(offset) || 0;
        return {
          offset,
          visitors: observable ? visitors : null,
          rate: observable ? pct(visitors, row.size) : null,
        };
      }),
    })),
    limits: [
      "A visitor with an identify id keeps that id across months. Anonymous identity rotates each month, so an anonymous returner counts as new in the later month.",
      "Later months are therefore a floor, not the full return rate. The identified share shows how much of each cohort can be followed.",
      "First visit means the first pageview still stored. Retention cleanup and the site reset move that line.",
      "Blank cells have not happened yet. A zero means the month passed and nobody from the cohort came back.",
    ],
  };
}

// ---------- Public status page ----------

function slugify(name: string) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "").slice(0, 40) || "status";
  return `${base}-${randomBytes(4).toString("hex").slice(0, 6)}`;
}

export async function statusPageState(websiteId: string) {
  const setting = await prisma.pulseSiteSetting.upsert({
    where: { websiteId }, create: { websiteId }, update: {},
  });
  const monitor = await prisma.pulseUptimeMonitor.findUnique({
    where: { websiteId }, select: { enabled: true, url: true, lastCheckedAt: true },
  });
  return {
    enabled: setting.statusEnabled,
    slug: setting.statusSlug,
    monitored: Boolean(monitor),
    monitorEnabled: monitor?.enabled ?? false,
    lastCheckedAt: monitor?.lastCheckedAt?.toISOString() ?? null,
  };
}

export async function updateStatusPage(
  user: { id: string; username: string },
  website: { id: string; name: string },
  action: string,
) {
  const current = await prisma.pulseSiteSetting.upsert({
    where: { websiteId: website.id }, create: { websiteId: website.id }, update: {},
  });
  let data: { statusEnabled?: boolean; statusSlug?: string } = {};
  if (action === "enable") {
    data = {
      statusEnabled: true,
      statusSlug: current.statusSlug || slugify(website.name),
    };
  } else if (action === "disable") {
    data = { statusEnabled: false };
  } else if (action === "rotate") {
    data = { statusSlug: slugify(website.name) };
  } else {
    throw badRequest("Choose enable, disable or rotate");
  }
  await prisma.pulseSiteSetting.update({ where: { websiteId: website.id }, data });
  await audit(user, `status-page.${action}`, website.id, {});
  return statusPageState(website.id);
}

// The public page shows state, uptime, downtime and incident times only.
// It never shows visitor numbers, the monitor address, delivery targets,
// response codes or probe error text. A disabled page is a plain 404,
// and the slug carries a random suffix so unpublished pages cannot be
// found by guessing the site name. The older token address still works
// for sites that published it.
export async function publicStatusData(slugOrId: string, token: string | null) {
  const setting = /^[a-z0-9][a-z0-9-]{2,80}$/.test(slugOrId)
    ? await prisma.pulseSiteSetting.findFirst({
      where: { statusSlug: slugOrId, statusEnabled: true },
      include: { website: true },
    })
    : null;
  if (!setting || setting.website.deletedAt) {
    if (/^[0-9a-f-]{36}$/i.test(slugOrId) && token) {
      const legacy = await statusData(slugOrId, token);
      if (!legacy) return null;
      return {
        name: legacy.name, domain: legacy.domain, state: legacy.state,
        lastCheckedAt: legacy.lastCheckedAt,
        uptime24h: legacy.uptime24h, uptime30d: legacy.uptime30d,
        downtime24hMinutes: legacy.downtime24hMinutes,
        downtime30dMinutes: legacy.downtime30dMinutes,
        recentChecks: legacy.recentChecks.map((check) => ({
          up: check.up, createdAt: check.createdAt,
        })),
        incidents: legacy.incidents,
      };
    }
    return null;
  }
  const websiteId = setting.websiteId;
  const monitor = await prisma.pulseUptimeMonitor.findUnique({ where: { websiteId } });
  const now = Date.now();
  const checks = monitor
    ? await prisma.pulseUptimeCheck.findMany({
      where: { websiteId, createdAt: { gte: new Date(now - 30 * 86400000) } },
      orderBy: { createdAt: "desc" }, take: 500,
    })
    : [];
  const incidents = monitor
    ? await prisma.pulseUptimeIncident.findMany({
      where: { websiteId }, orderBy: { startedAt: "desc" }, take: 10,
    })
    : [];
  const uptimeFor = (since: number) => {
    const rows = checks.filter((check) => check.createdAt.getTime() >= since);
    return rows.length
      ? Math.round((rows.filter((check) => check.up).length / rows.length) * 1000) / 10
      : null;
  };
  const latest = checks[0] || null;
  return {
    name: setting.website.name,
    domain: setting.website.domain,
    state: !monitor ? "not-monitored" : latest ? (latest.up ? "up" : "down") : "no-checks-yet",
    lastCheckedAt: latest?.createdAt.toISOString() ?? null,
    uptime24h: uptimeFor(now - 86400000),
    uptime30d: uptimeFor(now - 30 * 86400000),
    downtime24hMinutes: downtimeMinutes(incidents, now - 86400000, now),
    downtime30dMinutes: downtimeMinutes(incidents, now - 30 * 86400000, now),
    recentChecks: checks.slice(0, 20).map((check) => ({
      up: check.up, createdAt: check.createdAt.toISOString(),
    })),
    incidents: incidents.map((incident) => ({
      startedAt: incident.startedAt.toISOString(),
      endedAt: incident.endedAt?.toISOString() ?? null,
    })),
  };
}
