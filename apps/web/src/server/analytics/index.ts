import { ownColumn } from "../batch-b";
export { ownColumn };
import { prisma } from "../db";
import { badRequest } from "../errors";

export type Range = { start: Date; end: Date; unit: string; timezone: string };

const PERIOD_DAYS: Record<string, number> = {
  today: 0, "24h": 1, "7d": 7, "30d": 30, "90d": 90, "6month": 182, "12month": 365,
};

export function parseRange(params: URLSearchParams): Range {
  const now = new Date();
  let start: Date;
  let end: Date = now;
  const startAt = params.get("startAt");
  const endAt = params.get("endAt");
  const period = params.get("period");
  if (startAt || endAt) {
    if (period) throw badRequest("Use either a period or an explicit range, not both");
    start = startAt ? new Date(Number(startAt)) : new Date(now.getTime() - 30 * 86400000);
    end = endAt ? new Date(Number(endAt)) : now;
  } else if (params.get("startDate") || params.get("endDate")) {
    start = params.get("startDate") ? new Date(params.get("startDate") as string) : new Date(now.getTime() - 30 * 86400000);
    end = params.get("endDate") ? new Date(params.get("endDate") as string) : now;
  } else {
    const days = PERIOD_DAYS[period || "30d"];
    if (days === undefined) throw badRequest("Unknown period");
    start = new Date(now);
    if (period === "today") start.setHours(0, 0, 0, 0);
    else start.setDate(start.getDate() - days);
  }
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    throw badRequest("Invalid date range");
  }
  const spanDays = (end.getTime() - start.getTime()) / 86400000;
  const requestedUnit = params.get("unit");
  const unit = requestedUnit && ["minute", "hour", "day", "month", "year"].includes(requestedUnit)
    ? requestedUnit
    : spanDays <= 2 ? "hour" : spanDays > 120 ? "month" : "day";
  const timezone = params.get("timezone") || "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
  } catch {
    throw badRequest("Invalid timezone");
  }
  return { start, end, unit, timezone };
}

export function parsePaging(params: URLSearchParams, defaultSize = 20) {
  const page = Math.max(1, Number(params.get("page") || 1) || 1);
  const pageSize = Math.min(200, Math.max(1, Number(params.get("pageSize") || defaultSize) || defaultSize));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

export const FILTER_COLUMNS: Record<string, string> = {
  path: "e.url_path",
  referrer: "e.referrer_domain",
  domain: "e.referrer_domain",
  title: "e.page_title",
  query: "e.url_query",
  hostname: "e.hostname",
  tag: "e.tag",
  event: "e.event_name",
  utmSource: "e.utm_source",
  utmMedium: "e.utm_medium",
  utmCampaign: "e.utm_campaign",
  utmTerm: "e.utm_term",
  utmContent: "e.utm_content",
  browser: "s.browser",
  os: "s.os",
  device: "s.device",
  screen: "s.screen",
  country: "s.country",
  region: "s.region",
  city: "s.city",
  language: "s.language",
  distinctId: "s.distinct_id",
};

export type FieldFilter = { field: string; operator: string; value?: string };
export type PropertyFilter = { scope: "event" | "session"; key: string; operator: string; value?: string };
export type SegmentParameters = {
  filters?: FieldFilter[];
  propertyFilters?: PropertyFilter[];
  match?: string;
  action?: { type: "page" | "event"; value: string };
  rangeDays?: number;
};

const OPERATORS = new Set([
  "eq", "neq", "contains", "does-not-contain", "regex", "not-regex", "set", "not-set",
  "true", "false", "gt", "lt", "gte", "lte", "before", "after",
]);

class ClauseBuilder {
  values: unknown[] = [];
  add(value: unknown) {
    this.values.push(value);
    return `$${this.values.length}`;
  }
}

function textClause(b: ClauseBuilder, column: string, operator: string, value: string) {
  if (operator === "regex" || operator === "not-regex") {
    if (value.length > 200) throw badRequest("That pattern is too long");
    try { new RegExp(value); } catch { throw badRequest("That pattern is not a valid regular expression"); }
  }
  switch (operator) {
    case "eq": return `${column} = ${b.add(value)}`;
    case "neq": return `${column} IS DISTINCT FROM ${b.add(value)}`;
    case "contains": return `${column} ILIKE ${b.add(`%${value}%`)}`;
    case "does-not-contain": return `(${column} IS NULL OR ${column} NOT ILIKE ${b.add(`%${value}%`)})`;
    case "regex": return `${column} ~ ${b.add(value)}`;
    case "not-regex": return `(${column} IS NULL OR ${column} !~ ${b.add(value)})`;
    case "set": return `(${column} IS NOT NULL AND ${column} <> '')`;
    case "not-set": return `(${column} IS NULL OR ${column} = '')`;
    case "gt": return `${column} > ${b.add(value)}`;
    case "lt": return `${column} < ${b.add(value)}`;
    case "gte": return `${column} >= ${b.add(value)}`;
    case "lte": return `${column} <= ${b.add(value)}`;
    default: throw badRequest(`Operator ${operator} does not apply to this field`);
  }
}

function propertyClause(b: ClauseBuilder, filter: PropertyFilter) {
  const operator = filter.operator || "eq";
  if (!OPERATORS.has(operator)) throw badRequest(`Unknown operator: ${operator}`);
  const table = filter.scope === "session" ? "session_data" : "event_data";
  const join = filter.scope === "session"
    ? "d.session_id = e.session_id"
    : "d.website_event_id = e.id";
  const keyPh = b.add(filter.key);
  const base = `SELECT 1 FROM ${table} d WHERE d.website_id = e.website_id AND ${join} AND d.data_key = ${keyPh}`;
  const value = filter.value ?? "";
  if (operator === "set") return `EXISTS (${base})`;
  if (operator === "not-set") return `NOT EXISTS (${base})`;
  let condition: string;
  if (["gt", "lt", "gte", "lte"].includes(operator)) {
    const num = Number(value);
    if (Number.isNaN(num)) throw badRequest("Numeric comparison needs a number");
    const symbol = { gt: ">", lt: "<", gte: ">=", lte: "<=" }[operator as "gt"];
    condition = `d.number_value ${symbol} ${b.add(num)}`;
  } else if (operator === "before" || operator === "after") {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) throw badRequest("Date comparison needs a date");
    condition = `d.date_value ${operator === "before" ? "<" : ">"} ${b.add(date)}`;
  } else if (operator === "true" || operator === "false") {
    condition = `d.string_value = ${b.add(operator)}`;
  } else if (operator === "eq" && value !== "" && !Number.isNaN(Number(value))) {
    condition = `(d.string_value = ${b.add(value)} OR d.number_value = ${b.add(Number(value))})`;
  } else {
    condition = textClause(b, "COALESCE(d.string_value, d.number_value::text)", operator, value);
  }
  return `EXISTS (${base} AND ${condition})`;
}

function fieldClause(b: ClauseBuilder, filter: FieldFilter) {
  const column = ownColumn(FILTER_COLUMNS, filter.field);
  if (!column) throw badRequest(`Unknown filter field: ${filter.field}`);
  const operator = filter.operator || "eq";
  if (!OPERATORS.has(operator)) throw badRequest(`Unknown operator: ${operator}`);
  return textClause(b, column, operator, filter.value ?? "");
}

function parseJsonParam<T>(params: URLSearchParams, name: string): T[] {
  const raw = params.get(name);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error("not an array");
    return parsed as T[];
  } catch {
    throw badRequest(`Invalid ${name} parameter`);
  }
}

async function segmentClauses(b: ClauseBuilder, websiteId: string, params: URLSearchParams) {
  const ids = [...params.getAll("segment"), ...params.getAll("cohort")]
    .flatMap((v) => v.split(",")).map((v) => v.trim()).filter(Boolean);
  if (!ids.length) return [];
  const segments = await prisma.segment.findMany({ where: { id: { in: ids }, websiteId } });
  if (segments.length !== ids.length) throw badRequest("Unknown segment or cohort");
  const clauses: string[] = [];
  for (const segment of segments) {
    const p = (segment.parameters || {}) as SegmentParameters;
    const inner: string[] = [];
    for (const f of p.filters || []) inner.push(fieldClause(b, f));
    for (const f of p.propertyFilters || []) inner.push(propertyClause(b, f));
    if (segment.type === "cohort" && p.action?.value) {
      const typePh = b.add(p.action.type === "event" ? 2 : 1);
      const column = p.action.type === "event" ? "event_name" : "url_path";
      const valuePh = b.add(p.action.value);
      let rangeClause = "";
      if (p.rangeDays && p.rangeDays > 0) {
        rangeClause = ` AND created_at >= ${b.add(new Date(Date.now() - p.rangeDays * 86400000))}`;
      }
      inner.push(
        `e.session_id IN (SELECT session_id FROM website_event WHERE website_id = e.website_id AND event_type = ${typePh} AND ${column} = ${valuePh}${rangeClause})`,
      );
    }
    if (inner.length) {
      clauses.push(`(${inner.join(p.match === "any" ? " OR " : " AND ")})`);
    }
  }
  return clauses;
}

export async function buildWhere(
  websiteId: string, range: Range, params: URLSearchParams, resetAt?: Date | null,
) {
  const b = new ClauseBuilder();
  const clauses = [
    `e.website_id = ${b.add(websiteId)}::uuid`,
    `e.created_at >= ${b.add(range.start)}`,
    `e.created_at <= ${b.add(range.end)}`,
  ];
  if (resetAt) clauses.push(`e.created_at >= ${b.add(resetAt)}`);
  // Bot sessions are recorded and flagged. While the site filter is on
  // they stay out of every report built on this clause; turning the
  // filter off brings them back, including past bot visits.
  if (!process.env.DISABLE_BOT_CHECK) {
    const setting = await prisma.pulseSiteSetting.findUnique({
      where: { websiteId }, select: { filterBots: true },
    });
    if (setting?.filterBots !== false) clauses.push("s.is_bot = false");
  }
  for (const [key, column] of Object.entries(FILTER_COLUMNS)) {
    const value = params.get(key);
    if (value) clauses.push(`${column} = ${b.add(value)}`);
  }
  const eventType = params.get("eventType");
  if (eventType) clauses.push(`e.event_type = ${b.add(Number(eventType))}`);
  if (params.get("excludeBounce") === "true") {
    clauses.push(
      `e.visit_id IN (SELECT visit_id FROM website_event WHERE website_id = e.website_id AND created_at >= ${b.add(range.start)} AND created_at <= ${b.add(range.end)} GROUP BY visit_id HAVING COUNT(*) FILTER (WHERE event_type = 1) > 1)`,
    );
  }
  const userClauses: string[] = [];
  for (const f of parseJsonParam<FieldFilter>(params, "filters")) userClauses.push(fieldClause(b, f));
  for (const f of parseJsonParam<PropertyFilter>(params, "propertyFilters")) userClauses.push(propertyClause(b, f));
  if (userClauses.length) {
    clauses.push(`(${userClauses.join(params.get("match") === "any" ? " OR " : " AND ")})`);
  }
  clauses.push(...await segmentClauses(b, websiteId, params));
  return { where: clauses.join(" AND "), values: b.values };
}

async function statsFor(websiteId: string, range: Range, params: URLSearchParams, resetAt?: Date | null) {
  const { where, values } = await buildWhere(websiteId, range, params, resetAt);
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT
       COUNT(*) FILTER (WHERE e.event_type = 1)::bigint AS pageviews,
       COUNT(DISTINCT e.session_id)::bigint AS visitors,
       COUNT(DISTINCT e.visit_id)::bigint AS visits
     FROM website_event e JOIN session s ON s.id = e.session_id
     WHERE ${where}`,
    ...values,
  );
  const visitRows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT
       COUNT(*) FILTER (WHERE pageviews <= 1)::bigint AS bounces,
       COALESCE(AVG(duration), 0)::float AS totaltime
     FROM (
       SELECT e.visit_id,
              COUNT(*) FILTER (WHERE e.event_type = 1) AS pageviews,
              EXTRACT(EPOCH FROM (MAX(e.created_at) - MIN(e.created_at))) AS duration
       FROM website_event e JOIN session s ON s.id = e.session_id
       WHERE ${where}
       GROUP BY e.visit_id
     ) visits`,
    ...values,
  );
  return {
    pageviews: Number(rows[0].pageviews),
    visitors: Number(rows[0].visitors),
    visits: Number(rows[0].visits),
    bounces: Number(visitRows[0].bounces),
    totaltime: Math.round(Number(visitRows[0].totaltime)),
  };
}

export async function getStats(websiteId: string, range: Range, params: URLSearchParams, resetAt?: Date | null) {
  const current = await statsFor(websiteId, range, params, resetAt);
  const span = range.end.getTime() - range.start.getTime();
  const prevRange = params.get("compare") === "yoy"
    ? { ...range, start: new Date(range.start.getTime() - 365 * 86400000), end: new Date(range.end.getTime() - 365 * 86400000) }
    : { ...range, start: new Date(range.start.getTime() - span), end: range.start };
  const previous = await statsFor(websiteId, prevRange, params, resetAt);
  const shape = (key: keyof typeof current) => ({ value: current[key], prev: previous[key] });
  return {
    pageviews: shape("pageviews"),
    visitors: shape("visitors"),
    visits: shape("visits"),
    bounces: shape("bounces"),
    totaltime: shape("totaltime"),
  };
}

export function bucketSeries<T extends { bucket: Date }>(
  rows: T[], range: Range, fill: (row: T | undefined, x: string) => Record<string, unknown>,
) {
  const byBucket = new Map(rows.map((r) => [new Date(r.bucket).getTime(), r]));
  const stepMs = range.unit === "minute" ? 60000 : range.unit === "hour" ? 3600000 : range.unit === "month" ? 30 * 86400000 : 86400000;
  const series: Record<string, unknown>[] = [];
  const cursor = new Date(range.start);
  if (range.unit === "day" || range.unit === "month") cursor.setHours(0, 0, 0, 0);
  if (range.unit === "month") cursor.setDate(1);
  if (range.unit === "hour") cursor.setMinutes(0, 0, 0);
  if (range.unit === "minute") cursor.setSeconds(0, 0);
  let guard = 0;
  while (cursor <= range.end && guard < 1000) {
    guard += 1;
    series.push(fill(byBucket.get(cursor.getTime()), cursor.toISOString()));
    if (range.unit === "month") cursor.setMonth(cursor.getMonth() + 1);
    else if (range.unit === "year") cursor.setFullYear(cursor.getFullYear() + 1);
    else cursor.setTime(cursor.getTime() + stepMs);
  }
  return series;
}

export async function getPageviews(websiteId: string, range: Range, params: URLSearchParams, resetAt?: Date | null) {
  const { where, values } = await buildWhere(websiteId, range, params, resetAt);
  const tzIndex = values.length + 1;
  const rows = await prisma.$queryRawUnsafe<{ bucket: Date; pageviews: bigint; visitors: bigint }[]>(
    `SELECT date_trunc('${range.unit}', e.created_at AT TIME ZONE $${tzIndex}) AS bucket,
            COUNT(*) FILTER (WHERE e.event_type = 1)::bigint AS pageviews,
            COUNT(DISTINCT e.session_id)::bigint AS visitors
     FROM website_event e JOIN session s ON s.id = e.session_id
     WHERE ${where}
     GROUP BY bucket ORDER BY bucket`,
    ...values, range.timezone,
  );
  const series = bucketSeries(rows, range, (row, x) => ({
    x,
    pageviews: row ? Number(row.pageviews) : 0,
    visitors: row ? Number(row.visitors) : 0,
  })) as { x: string; pageviews: number; visitors: number }[];
  if (series.every((p) => p.pageviews === 0) && rows.length) {
    return rows.map((r) => ({
      x: new Date(r.bucket).toISOString(),
      pageviews: Number(r.pageviews),
      visitors: Number(r.visitors),
    }));
  }
  return series;
}

const CHANNEL_CASE = `CASE
  WHEN e.utm_medium IN ('cpc', 'ppc', 'paid') THEN 'Paid search'
  WHEN e.utm_source IS NOT NULL THEN 'Campaign'
  WHEN e.referrer_domain ILIKE '%google%' OR e.referrer_domain ILIKE '%bing%' OR e.referrer_domain ILIKE '%duckduckgo%' THEN 'Organic search'
  WHEN e.referrer_domain ILIKE '%x.com%' OR e.referrer_domain ILIKE '%twitter%' OR e.referrer_domain ILIKE '%facebook%' OR e.referrer_domain ILIKE '%instagram%' OR e.referrer_domain ILIKE '%linkedin%' THEN 'Social'
  WHEN e.referrer_domain IS NOT NULL THEN 'Referral'
  ELSE 'Direct' END`;

export const METRIC_COLUMNS: Record<string, string> = {
  path: "e.url_path",
  referrer: "e.referrer_domain",
  domain: "e.referrer_domain",
  title: "e.page_title",
  query: "e.url_query",
  hostname: "e.hostname",
  event: "e.event_name",
  tag: "e.tag",
  utmSource: "e.utm_source",
  utmMedium: "e.utm_medium",
  utmCampaign: "e.utm_campaign",
  utmTerm: "e.utm_term",
  utmContent: "e.utm_content",
  browser: "s.browser",
  os: "s.os",
  device: "s.device",
  screen: "s.screen",
  country: "s.country",
  region: "s.region",
  city: "s.city",
  language: "s.language",
  distinctId: "s.distinct_id",
  channel: CHANNEL_CASE,
};

export async function getMetrics(
  websiteId: string, range: Range, params: URLSearchParams, resetAt?: Date | null, expanded = false,
) {
  const type = params.get("type") || "path";
  const limit = Math.min(Math.max(Number(params.get("limit") || 10), 1), 500);
  const { where, values } = await buildWhere(websiteId, range, params, resetAt);

  if (type === "entry" || type === "exit") {
    const order = type === "entry" ? "ASC" : "DESC";
    const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
      `SELECT COALESCE(x, '') AS x, COUNT(*)::bigint AS y,
              COUNT(DISTINCT session_id)::bigint AS visitors,
              COUNT(*)::bigint AS visits
       FROM (
         SELECT DISTINCT ON (e.visit_id) e.visit_id, e.session_id, e.url_path AS x
         FROM website_event e JOIN session s ON s.id = e.session_id
         WHERE ${where} AND e.event_type = 1
         ORDER BY e.visit_id, e.created_at ${order}
       ) edges
       GROUP BY x ORDER BY y DESC LIMIT ${limit}`,
      ...values,
    );
    return rows.map((r) => {
      const base = { x: String(r.x || "(none)"), y: Number(r.y) };
      return expanded
        ? { ...base, visitors: Number(r.visitors), visits: Number(r.visits), bounces: 0, bounceRate: 0, totaltime: 0, viewsPerVisit: 1 }
        : base;
    });
  }

  const column = ownColumn(METRIC_COLUMNS, type);
  if (!column) throw badRequest(`Unknown metric type: ${type}`);
  const extra = type === "event" ? "AND e.event_type = 2" : "AND e.event_type = 1";
  if (!expanded) {
    const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
      `SELECT COALESCE(${column}, '') AS x,
              COUNT(*)::bigint AS y,
              COUNT(DISTINCT e.session_id)::bigint AS visitors,
              COUNT(DISTINCT e.visit_id)::bigint AS visits
       FROM website_event e JOIN session s ON s.id = e.session_id
       WHERE ${where} ${extra}
       GROUP BY x ORDER BY y DESC LIMIT ${limit}`,
      ...values,
    );
    return rows.map((r) => ({ x: String(r.x || "(none)"), y: Number(r.y) }));
  }
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT x,
            SUM(views)::bigint AS y,
            COUNT(DISTINCT session_id)::bigint AS visitors,
            COUNT(*)::bigint AS visits,
            COUNT(*) FILTER (WHERE views <= 1)::bigint AS bounces,
            COALESCE(AVG(duration), 0)::float AS totaltime
     FROM (
       SELECT COALESCE(${column}, '') AS x, e.visit_id, e.session_id,
              COUNT(*) AS views,
              EXTRACT(EPOCH FROM (MAX(e.created_at) - MIN(e.created_at))) AS duration
       FROM website_event e JOIN session s ON s.id = e.session_id
       WHERE ${where} ${extra}
       GROUP BY x, e.visit_id, e.session_id
     ) per_visit
     GROUP BY x ORDER BY y DESC LIMIT ${limit}`,
    ...values,
  );
  return rows.map((r) => {
    const visits = Number(r.visits);
    const y = Number(r.y);
    return {
      x: String(r.x || "(none)"), y,
      visitors: Number(r.visitors), visits,
      bounces: Number(r.bounces),
      bounceRate: visits ? Math.round((Number(r.bounces) / visits) * 100) : 0,
      totaltime: Math.round(Number(r.totaltime)),
      viewsPerVisit: visits ? Math.round((y / visits) * 100) / 100 : 0,
    };
  });
}

export async function getValues(websiteId: string, params: URLSearchParams) {
  const type = params.get("type") || "path";
  const column = ownColumn(METRIC_COLUMNS, type);
  if (!column) throw badRequest(`Unknown metric type: ${type}`);
  const search = params.get("search") || "";
  const rows = await prisma.$queryRawUnsafe<{ value: string }[]>(
    `SELECT DISTINCT ${column} AS value
     FROM website_event e JOIN session s ON s.id = e.session_id
     WHERE e.website_id = $1::uuid AND ${column} IS NOT NULL AND ${column} ILIKE $2
     ORDER BY value LIMIT 100`,
    websiteId, `%${search}%`,
  );
  return rows.map((r) => ({ value: r.value }));
}
