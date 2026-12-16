import { createHash, randomBytes, timingSafeEqual } from "crypto";
import { prisma } from "./db";
import { mapChunked } from "./parallel";
import { badRequest, notFound, unauthorized } from "./errors";
import { accessibleWhere } from "./auth";
import { getMetrics, parseRange } from "./analytics";
import { filterBotsFor, siteTotals } from "./pulse";
import { audit } from "./wave5";

// Batch two operator features: broken page report, campaign link builder,
// side by side website comparison, bot filter setting and the deploy
// annotation webhook.

function periodDays(query: URLSearchParams, fallback = 30) {
  const days = Number(query.get("days") || fallback);
  return [1, 7, 30, 90].includes(days) ? days : fallback;
}

// ---------- Broken pages ----------

// A pageview counts as broken when the tracker was told the status code
// was 404 (or another 4xx or 5xx), or when the path or title looks like a
// not-found page. The second signal is a guess and the report says so.
export async function brokenPagesReport(
  website: { id: string; resetAt: Date | null }, query: URLSearchParams,
) {
  const days = periodDays(query);
  const end = new Date();
  const start = new Date(end.getTime() - days * 86400000);
  const botClause = (await filterBotsFor(website.id))
    ? "AND s.is_bot = false" : "";
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]> (
    `SELECT e.url_path,
            COUNT(*)::bigint AS views,
            COUNT(DISTINCT e.session_id)::bigint AS visitors,
            COUNT(*) FILTER (WHERE e.status_code IS NOT NULL)::bigint AS confirmed,
            MIN(e.created_at) AS first_seen,
            MAX(e.created_at) AS last_seen
     FROM website_event e JOIN session s ON s.id = e.session_id
     WHERE e.website_id = $1::uuid AND e.event_type = 1
       AND e.created_at >= $2 AND e.created_at <= $3
       ${botClause}
       AND (e.status_code >= 400
            OR e.url_path ILIKE '%404%' OR e.url_path ILIKE '%not-found%'
            OR e.page_title ILIKE '%not found%' OR e.page_title ILIKE '%404%')
     GROUP BY e.url_path ORDER BY views DESC LIMIT 50`,
    website.id, start, end,
  );
  const referrerRows = await prisma.$queryRawUnsafe<Record<string, unknown>[]> (
    `SELECT e.url_path, e.referrer_domain, e.referrer_path, COUNT(*)::bigint AS views
     FROM website_event e JOIN session s ON s.id = e.session_id
     WHERE e.website_id = $1::uuid AND e.event_type = 1
       AND e.created_at >= $2 AND e.created_at <= $3
       ${botClause}
       AND (e.status_code >= 400
            OR e.url_path ILIKE '%404%' OR e.url_path ILIKE '%not-found%'
            OR e.page_title ILIKE '%not found%' OR e.page_title ILIKE '%404%')
     GROUP BY e.url_path, e.referrer_domain, e.referrer_path
     ORDER BY views DESC LIMIT 200`,
    website.id, start, end,
  );
  const totals = await siteTotals(website.id, start, end);
  const brokenViews = rows.reduce((sum, row) => sum + Number(row.views), 0);
  const pages = rows.map((row) => {
    const path = String(row.url_path || "(none)");
    const referrers = referrerRows
      .filter((ref) => String(ref.url_path || "(none)") === path)
      .slice(0, 5)
      .map((ref) => ({
        referrer: ref.referrer_domain
          ? `${ref.referrer_domain}${ref.referrer_path || ""}` : "Direct",
        views: Number(ref.views),
      }));
    return {
      path,
      views: Number(row.views),
      visitors: Number(row.visitors),
      confirmed: Number(row.confirmed),
      sharePct: totals.pageviews
        ? Math.round((Number(row.views) / totals.pageviews) * 1000) / 10 : 0,
      firstSeen: new Date(row.first_seen as Date).toISOString(),
      lastSeen: new Date(row.last_seen as Date).toISOString(),
      referrers,
    };
  });
  return {
    days,
    totalPageviews: totals.pageviews,
    brokenViews,
    brokenSharePct: totals.pageviews
      ? Math.round((brokenViews / totals.pageviews) * 1000) / 10 : 0,
    pages,
  };
}

// ---------- Campaign links ----------

export function buildCampaignUrl(input: {
  url: string; source: string; medium: string; campaign: string;
  term?: string | null; content?: string | null;
}) {
  let parsed: URL;
  try {
    parsed = new URL(input.url.trim());
  } catch {
    throw badRequest("That destination address does not look right");
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw badRequest("Campaign links must start with http:// or https://");
  }
  if (parsed.username || parsed.password) {
    throw badRequest("Campaign links cannot carry a username or password");
  }
  const set = (key: string, value?: string | null) => {
    const clean = (value || "").trim().slice(0, 120);
    if (clean) parsed.searchParams.set(key, clean);
    else parsed.searchParams.delete(key);
  };
  set("utm_source", input.source);
  set("utm_medium", input.medium);
  set("utm_campaign", input.campaign);
  set("utm_term", input.term);
  set("utm_content", input.content);
  const built = parsed.toString();
  if (built.length > 1000) throw badRequest("That campaign link is too long");
  return built;
}

export async function campaignLinks(websiteId: string) {
  const links = await prisma.pulseCampaignLink.findMany({
    where: { websiteId }, orderBy: { createdAt: "desc" }, take: 100,
  });
  const results = await mapChunked(links, 10, async (link) => {
    const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]> (
      `SELECT COUNT(*)::bigint AS pageviews,
              COUNT(DISTINCT session_id)::bigint AS visitors
       FROM website_event
       WHERE website_id = $1::uuid AND event_type = 1
         AND utm_source = $2 AND utm_medium = $3 AND utm_campaign = $4`,
      websiteId, link.source, link.medium, link.campaign,
    );
    return {
      id: link.id, name: link.name, url: link.url,
      source: link.source, medium: link.medium, campaign: link.campaign,
      term: link.term, content: link.content,
      pageviews: Number(rows[0].pageviews), visitors: Number(rows[0].visitors),
      createdAt: link.createdAt.toISOString(),
    };
  });
  return { links: results };
}

// ---------- Compare two websites ----------

export async function compareWebsites(
  user: { id: string; role: string }, query: URLSearchParams,
) {
  const days = periodDays(query);
  const aId = query.get("a") || "";
  const bId = query.get("b") || "";
  const websites = await prisma.website.findMany({
    where: { deletedAt: null, ...(await accessibleWhere(user)) },
    orderBy: { name: "asc" },
    select: { id: true, name: true, domain: true, resetAt: true },
  });
  const pick = (id: string, fallbackIndex: number) =>
    websites.find((site) => site.id === id) || websites[fallbackIndex] || null;
  const a = pick(aId, 0);
  const b = pick(bId, websites.length > 1 ? 1 : 0);
  if (!a || !b) throw badRequest("Add a website first, then compare");
  if ((aId && a.id !== aId) || (bId && b.id !== bId)) {
    throw notFound("Website not found");
  }
  const end = new Date();
  const start = new Date(end.getTime() - days * 86400000);
  const prevStart = new Date(start.getTime() - days * 86400000);
  const describe = async (site: typeof a) => {
    const [current, previous] = await Promise.all([
      siteTotals(site.id, start, end),
      siteTotals(site.id, prevStart, start),
    ]);
    const params = new URLSearchParams({
      startAt: String(start.getTime()), endAt: String(end.getTime()), limit: "8",
    });
    const range = parseRange(params);
    const topFor = async (type: string) => {
      const metricParams = new URLSearchParams(params);
      metricParams.set("type", type);
      return getMetrics(site.id, range, metricParams, site.resetAt)
        .catch(() => []);
    };
    const [topPages, topReferrers, seriesRows] = await Promise.all([
      topFor("path"), topFor("referrer"),
      prisma.$queryRawUnsafe<Record<string, unknown>[]> (
        `SELECT date_trunc('day', created_at) AS day,
                COUNT(*) FILTER (WHERE event_type = 1)::bigint AS pageviews,
                COUNT(DISTINCT session_id)::bigint AS visitors
         FROM website_event
         WHERE website_id = $1::uuid AND created_at >= $2 AND created_at <= $3
         GROUP BY day ORDER BY day`,
        site.id, start, end,
      ),
    ]);
    const byDay = new Map(seriesRows.map((row) => [
      new Date(row.day as Date).toISOString().slice(0, 10), row,
    ]));
    const series = Array.from({ length: days }, (_, index) => {
      const day = new Date(end.getTime() - (days - 1 - index) * 86400000);
      const row = byDay.get(day.toISOString().slice(0, 10));
      return {
        x: day.toISOString(),
        pageviews: row ? Number(row.pageviews) : 0,
        visitors: row ? Number(row.visitors) : 0,
      };
    });
    return {
      id: site.id, name: site.name, domain: site.domain,
      ...current, previous, topPages, topReferrers, series,
    };
  };
  const [left, right] = await Promise.all([describe(a), describe(b)]);
  return {
    days,
    websites: websites.map((site) => ({
      id: site.id, name: site.name, domain: site.domain,
    })),
    a: left,
    b: right,
  };
}

// ---------- Bot filter ----------

export async function botFilterState(websiteId: string) {
  const setting = await prisma.pulseSiteSetting.upsert({
    where: { websiteId }, create: { websiteId }, update: {},
  });
  const end = new Date();
  const start = new Date(end.getTime() - 30 * 86400000);
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]> (
    `SELECT COUNT(*) FILTER (WHERE s.is_bot)::bigint AS bot_views,
            COUNT(*)::bigint AS total_views,
            COUNT(DISTINCT e.session_id) FILTER (WHERE s.is_bot)::bigint AS bot_visitors
     FROM website_event e JOIN session s ON s.id = e.session_id
     WHERE e.website_id = $1::uuid AND e.event_type = 1
       AND e.created_at >= $2 AND e.created_at <= $3`,
    websiteId, start, end,
  );
  // Bot traffic detected at ingestion is stored apart from visitor
  // events, so count it alongside any older flagged sessions.
  const separateBots = await prisma.pulseBotEvent.count({
    where: { websiteId, createdAt: { gte: start, lte: end } },
  }).catch(() => 0);
  const botViews = Number(rows[0].bot_views) + separateBots;
  const totalViews = Number(rows[0].total_views) + separateBots;
  return {
    filterBots: setting.filterBots,
    botPageviews30d: botViews,
    totalPageviews30d: totalViews,
    botSharePct: totalViews ? Math.round((botViews / totalViews) * 1000) / 10 : 0,
    botVisitors30d: Number(rows[0].bot_visitors),
  };
}

// ---------- Deploy annotation webhook ----------

export function hashDeployToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function deployWebhookState(websiteId: string) {
  const setting = await prisma.pulseSiteSetting.upsert({
    where: { websiteId }, create: { websiteId }, update: {},
  });
  const recent = await prisma.annotation.findMany({
    where: { websiteId, source: "deploy" },
    orderBy: { date: "desc" }, take: 10,
  });
  return {
    configured: Boolean(setting.deployTokenHash),
    tokenCreatedAt: setting.deployTokenCreatedAt?.toISOString() ?? null,
    recent: recent.map((row) => ({
      id: row.id, note: row.note, date: row.date.toISOString(),
    })),
  };
}

export async function rotateDeployToken(
  user: { id: string; username: string }, websiteId: string,
) {
  const token = `pulse-deploy-${randomBytes(24).toString("base64url")}`;
  await prisma.pulseSiteSetting.upsert({
    where: { websiteId },
    create: {
      websiteId, deployTokenHash: hashDeployToken(token),
      deployTokenCreatedAt: new Date(),
    },
    update: {
      deployTokenHash: hashDeployToken(token),
      deployTokenCreatedAt: new Date(),
    },
  });
  await audit(user, "deploy-token.rotate", websiteId, {});
  return { token, ...(await deployWebhookState(websiteId)) };
}

export async function revokeDeployToken(
  user: { id: string; username: string }, websiteId: string,
) {
  await prisma.pulseSiteSetting.upsert({
    where: { websiteId },
    create: { websiteId },
    update: { deployTokenHash: null, deployTokenCreatedAt: null },
  });
  await audit(user, "deploy-token.revoke", websiteId, {});
  return deployWebhookState(websiteId);
}

// Failed deploy posts are counted per website so a leaked or guessed
// token cannot be tried at full speed. The window is in memory, which
// matches the login limiter: one server process is the normal install.
const deployFailures = new Map<string, { count: number; resetAt: number }>();

export async function acceptDeployAnnotation(
  websiteId: string, req: Request, body: Record<string, unknown>,
) {
  const website = await prisma.website.findFirst({
    where: { id: websiteId, deletedAt: null }, select: { id: true, name: true },
  });
  if (!website) throw notFound("Website not found");
  const now = Date.now();
  const failures = deployFailures.get(websiteId);
  const header = req.headers.get("authorization") || "";
  const given = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const setting = await prisma.pulseSiteSetting.findUnique({ where: { websiteId } });
  const expected = setting?.deployTokenHash || "";
  const givenHash = given ? hashDeployToken(given) : "";
  const matches = Boolean(expected && givenHash)
    && expected.length === givenHash.length
    && timingSafeEqual(Buffer.from(expected), Buffer.from(givenHash));
  if (!matches) {
    // Guessing is throttled, but a correct token always works, so an
    // attacker who knows the website id cannot lock out real deploys.
    if (failures && failures.resetAt > now && failures.count >= 20) {
      throw unauthorized("Too many failed deploy posts. Try again later");
    }
    const entry = failures && failures.resetAt > now
      ? failures : { count: 0, resetAt: now + 15 * 60000 };
    entry.count += 1;
    deployFailures.set(websiteId, entry);
    throw unauthorized("Deploy token not recognised");
  }
  deployFailures.delete(websiteId);

  const noteRaw = String(body.note || body.title || body.message || "").trim();
  const version = String(body.version || body.release || "").trim().slice(0, 60);
  const note = (noteRaw || (version ? `Deploy ${version}` : "Deploy")).slice(0, 200);
  if (!note) throw badRequest("Add a note or a version");
  let date = new Date();
  if (body.date || body.deployedAt) {
    date = new Date(String(body.date || body.deployedAt));
    if (Number.isNaN(date.getTime())) throw badRequest("That deploy date does not look right");
    if (date.getTime() > now + 86400000) throw badRequest("Deploy date is too far in the future");
    if (date.getTime() < now - 366 * 86400000) throw badRequest("Deploy date is too far in the past");
  }
  const externalId = String(
    req.headers.get("idempotency-key") || body.idempotencyKey || body.deployId || "",
  ).trim().slice(0, 120) || null;
  if (externalId) {
    const existing = await prisma.annotation.findFirst({
      where: { websiteId, externalId },
    });
    if (existing) {
      return {
        ok: true, duplicate: true,
        annotation: {
          id: existing.id, note: existing.note,
          date: existing.date.toISOString(), source: existing.source,
        },
      };
    }
  }
  const annotation = await prisma.annotation.create({
    data: {
      websiteId, date, allDay: false,
      note: version && !note.includes(version) ? `${note} (${version})`.slice(0, 200) : note,
      source: "deploy", externalId,
    },
  }).catch(async (error: unknown) => {
    // A racing retry with the same idempotency key lands here.
    if (externalId) {
      const existing = await prisma.annotation.findFirst({
        where: { websiteId, externalId },
      });
      if (existing) return existing;
    }
    throw error;
  });
  await audit(
    { id: "", username: "deploy-webhook" },
    "annotation.deploy", websiteId,
    { annotationId: annotation.id, note: annotation.note },
  ).catch(() => undefined);
  return {
    ok: true, duplicate: false,
    annotation: {
      id: annotation.id, note: annotation.note,
      date: annotation.date.toISOString(), source: annotation.source,
    },
  };
}
