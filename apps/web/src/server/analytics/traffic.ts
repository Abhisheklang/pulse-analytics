import { prisma } from "../db";
import { badRequest, notFound } from "../errors";
import { bucketSeries, buildWhere, parsePaging, Range } from "./index";

const num = (v: unknown) => Number(v ?? 0);

// ---------- Events ----------

export async function listEvents(websiteId: string, range: Range, params: URLSearchParams, resetAt?: Date | null) {
  const { page, pageSize, offset } = parsePaging(params);
  const { where, values } = await buildWhere(websiteId, range, params, resetAt);
  const search = params.get("search") || "";
  const searchClause = search
    ? ` AND (e.event_name ILIKE $${values.length + 1} OR e.url_path ILIKE $${values.length + 1})`
    : "";
  const allValues = search ? [...values, `%${search}%`] : values;
  const orderBy = params.get("orderBy") === "eventName" ? "e.event_name" : "e.created_at";
  const direction = params.get("sortDescending") === "false" ? "ASC" : "DESC";
  const [rows, countRows] = await Promise.all([
    prisma.$queryRawUnsafe<Record<string, unknown>[]>(
      `SELECT e.id, e.created_at AS "createdAt", e.event_type AS "eventType", e.event_name AS "eventName",
              e.url_path AS "urlPath", e.page_title AS "pageTitle", e.referrer_domain AS "referrerDomain",
              e.tag, e.session_id AS "sessionId", e.visit_id AS "visitId",
              s.country, s.region, s.city, s.browser, s.os, s.device, s.distinct_id AS "distinctId"
       FROM website_event e JOIN session s ON s.id = e.session_id
       WHERE ${where}${searchClause}
       ORDER BY ${orderBy} ${direction} NULLS LAST
       LIMIT ${pageSize} OFFSET ${offset}`,
      ...allValues,
    ),
    prisma.$queryRawUnsafe<{ count: bigint }[]>(
      `SELECT COUNT(*)::bigint AS count FROM website_event e JOIN session s ON s.id = e.session_id
       WHERE ${where}${searchClause}`,
      ...allValues,
    ),
  ]);
  return { data: rows, count: num(countRows[0].count), page, pageSize };
}

export async function eventSeries(websiteId: string, range: Range, params: URLSearchParams, resetAt?: Date | null) {
  const { where, values } = await buildWhere(websiteId, range, params, resetAt);
  // A limit asks for the most frequent event names, grouped by name.
  // Without one, the series is the total across all events.
  const limitParam = params.get("limit");
  const split = params.get("split") === "event" || limitParam !== null;
  const nameLimit = Math.min(100, Math.max(1, Number(limitParam || 20) || 20));
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT date_trunc('${range.unit}', e.created_at AT TIME ZONE $${values.length + 1}) AS bucket,
            ${split ? "COALESCE(e.event_name, '') AS name," : ""}
            COUNT(*)::bigint AS events,
            COUNT(DISTINCT e.session_id)::bigint AS visitors
     FROM website_event e JOIN session s ON s.id = e.session_id
     WHERE ${where} AND e.event_type = 2
     GROUP BY bucket${split ? ", name" : ""} ORDER BY bucket`,
    ...values, range.timezone,
  );
  if (!split) {
    const typed = rows as unknown as { bucket: Date; events: bigint; visitors: bigint }[];
    const series = bucketSeries(typed, range, (row, x) => ({
      x, events: row ? num(row.events) : 0, visitors: row ? num(row.visitors) : 0,
    }));
    if (series.every((p) => p.events === 0) && typed.length) {
      return typed.map((r) => ({ x: new Date(r.bucket).toISOString(), events: num(r.events), visitors: num(r.visitors) }));
    }
    return series;
  }
  const totals = new Map<string, number>();
  for (const r of rows) totals.set(String(r.name), (totals.get(String(r.name)) || 0) + num(r.events));
  const topNames = new Set(
    [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, nameLimit).map(([name]) => name),
  );
  return rows
    .filter((r) => topNames.has(String(r.name)))
    .map((r) => ({
      x: new Date(r.bucket as Date).toISOString(), name: String(r.name),
      events: num(r.events), visitors: num(r.visitors),
    }));
}

export async function eventStats(websiteId: string, range: Range, params: URLSearchParams, resetAt?: Date | null) {
  const { where, values } = await buildWhere(websiteId, range, params, resetAt);
  const [totals, byName] = await Promise.all([
    prisma.$queryRawUnsafe<Record<string, unknown>[]>(
      `SELECT COUNT(*)::bigint AS events,
              COUNT(DISTINCT e.event_name)::bigint AS "uniqueEvents",
              COUNT(DISTINCT e.session_id)::bigint AS visitors,
              COUNT(DISTINCT e.visit_id)::bigint AS visits
       FROM website_event e JOIN session s ON s.id = e.session_id
       WHERE ${where} AND e.event_type = 2`,
      ...values,
    ),
    prisma.$queryRawUnsafe<Record<string, unknown>[]>(
      `SELECT e.event_name AS name, COUNT(*)::bigint AS events,
              COUNT(DISTINCT e.session_id)::bigint AS visitors,
              MAX(e.created_at) AS "lastSeen"
       FROM website_event e JOIN session s ON s.id = e.session_id
       WHERE ${where} AND e.event_type = 2 AND e.event_name IS NOT NULL
       GROUP BY e.event_name ORDER BY events DESC LIMIT 100`,
      ...values,
    ),
  ]);
  return {
    events: num(totals[0].events),
    uniqueEvents: num(totals[0].uniqueEvents),
    visitors: num(totals[0].visitors),
    visits: num(totals[0].visits),
    byName: byName.map((r) => ({
      name: String(r.name), events: num(r.events), visitors: num(r.visitors), lastSeen: r.lastSeen,
    })),
  };
}

// ---------- Sessions ----------

const SESSION_SORTS: Record<string, string> = {
  lastSeen: 'MAX(e.created_at)', firstSeen: 'MIN(e.created_at)',
  visits: "COUNT(DISTINCT e.visit_id)",
  views: "COUNT(*) FILTER (WHERE e.event_type = 1)",
  events: "COUNT(*) FILTER (WHERE e.event_type = 2)",
  country: "s.country",
};

export async function listSessions(websiteId: string, range: Range, params: URLSearchParams, resetAt?: Date | null) {
  const { page, pageSize, offset } = parsePaging(params);
  const { where, values } = await buildWhere(websiteId, range, params, resetAt);
  const search = params.get("search") || "";
  const searchClause = search
    ? ` AND (s.distinct_id ILIKE $${values.length + 1} OR s.country ILIKE $${values.length + 1} OR s.browser ILIKE $${values.length + 1} OR s.city ILIKE $${values.length + 1})`
    : "";
  const allValues = search ? [...values, `%${search}%`] : values;
  const orderBy = SESSION_SORTS[params.get("orderBy") || "lastSeen"] || SESSION_SORTS.lastSeen;
  const direction = params.get("sortDescending") === "false" ? "ASC" : "DESC";
  const [rows, countRows] = await Promise.all([
    prisma.$queryRawUnsafe<Record<string, unknown>[]>(
      `SELECT s.id, s.distinct_id AS "distinctId", s.country, s.region, s.city,
              s.browser, s.os, s.device, s.screen, s.language,
              MIN(e.created_at) AS "firstSeen", MAX(e.created_at) AS "lastSeen",
              COUNT(DISTINCT e.visit_id)::bigint AS visits,
              COUNT(*) FILTER (WHERE e.event_type = 1)::bigint AS views,
              COUNT(*) FILTER (WHERE e.event_type = 2)::bigint AS events
       FROM website_event e JOIN session s ON s.id = e.session_id
       WHERE ${where}${searchClause}
       GROUP BY s.id
       ORDER BY ${orderBy} ${direction} NULLS LAST
       LIMIT ${pageSize} OFFSET ${offset}`,
      ...allValues,
    ),
    prisma.$queryRawUnsafe<{ count: bigint }[]>(
      `SELECT COUNT(DISTINCT e.session_id)::bigint AS count
       FROM website_event e JOIN session s ON s.id = e.session_id
       WHERE ${where}${searchClause}`,
      ...allValues,
    ),
  ]);
  return {
    data: rows.map((r) => ({ ...r, visits: num(r.visits), views: num(r.views), events: num(r.events) })),
    count: num(countRows[0].count), page, pageSize,
  };
}

export async function sessionStats(websiteId: string, range: Range, params: URLSearchParams, resetAt?: Date | null) {
  const { where, values } = await buildWhere(websiteId, range, params, resetAt);
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT COUNT(DISTINCT e.session_id)::bigint AS visitors,
            COUNT(DISTINCT e.visit_id)::bigint AS visits,
            COUNT(*) FILTER (WHERE e.event_type = 1)::bigint AS views,
            COUNT(*) FILTER (WHERE e.event_type = 2)::bigint AS events,
            COUNT(DISTINCT e.session_id) FILTER (WHERE s.distinct_id IS NOT NULL)::bigint AS identified
     FROM website_event e JOIN session s ON s.id = e.session_id
     WHERE ${where}`,
    ...values,
  );
  const visitRows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT COUNT(*) FILTER (WHERE pageviews <= 1)::bigint AS bounces,
            COALESCE(AVG(duration), 0)::float AS totaltime
     FROM (
       SELECT e.visit_id, COUNT(*) FILTER (WHERE e.event_type = 1) AS pageviews,
              EXTRACT(EPOCH FROM (MAX(e.created_at) - MIN(e.created_at))) AS duration
       FROM website_event e JOIN session s ON s.id = e.session_id
       WHERE ${where} GROUP BY e.visit_id
     ) v`,
    ...values,
  );
  const visits = num(rows[0].visits);
  return {
    visitors: num(rows[0].visitors), visits,
    views: num(rows[0].views), events: num(rows[0].events),
    identified: num(rows[0].identified),
    bounces: num(visitRows[0].bounces),
    bounceRate: visits ? Math.round((num(visitRows[0].bounces) / visits) * 100) : 0,
    totaltime: Math.round(num(visitRows[0].totaltime)),
  };
}

export async function weeklyHeatmap(websiteId: string, range: Range, params: URLSearchParams, resetAt?: Date | null) {
  const { where, values } = await buildWhere(websiteId, range, params, resetAt);
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT EXTRACT(ISODOW FROM e.created_at AT TIME ZONE $${values.length + 1})::int AS day,
            EXTRACT(HOUR FROM e.created_at AT TIME ZONE $${values.length + 1})::int AS hour,
            COUNT(*) FILTER (WHERE e.event_type = 1)::bigint AS pageviews,
            COUNT(DISTINCT e.session_id)::bigint AS visitors
     FROM website_event e JOIN session s ON s.id = e.session_id
     WHERE ${where}
     GROUP BY day, hour ORDER BY day, hour`,
    ...values, range.timezone,
  );
  const grid: { day: number; hour: number; pageviews: number; visitors: number }[] = [];
  const byKey = new Map(rows.map((r) => [`${r.day}-${r.hour}`, r]));
  for (let day = 1; day <= 7; day++) {
    for (let hour = 0; hour < 24; hour++) {
      const row = byKey.get(`${day}-${hour}`);
      grid.push({ day, hour, pageviews: row ? num(row.pageviews) : 0, visitors: row ? num(row.visitors) : 0 });
    }
  }
  return grid;
}

export async function getSession(websiteId: string, sessionId: string) {
  const session = await prisma.session.findFirst({ where: { id: sessionId, websiteId } });
  if (!session) throw notFound("Session not found");
  const [totals, firstEvent] = await Promise.all([
    prisma.$queryRawUnsafe<Record<string, unknown>[]>(
      `SELECT COUNT(DISTINCT visit_id)::bigint AS visits,
              COUNT(*) FILTER (WHERE event_type = 1)::bigint AS views,
              COUNT(*) FILTER (WHERE event_type = 2)::bigint AS events,
              MIN(created_at) AS "firstSeen", MAX(created_at) AS "lastSeen"
       FROM website_event WHERE website_id = $1::uuid AND session_id = $2::uuid`,
      websiteId, sessionId,
    ),
    prisma.websiteEvent.findFirst({
      where: { websiteId, sessionId, eventType: 1 },
      orderBy: { createdAt: "asc" },
      select: { urlPath: true, referrerDomain: true, utmSource: true, utmMedium: true, utmCampaign: true },
    }),
  ]);
  return {
    ...session,
    visits: num(totals[0].visits), views: num(totals[0].views), events: num(totals[0].events),
    firstSeen: totals[0].firstSeen, lastSeen: totals[0].lastSeen,
    entryPage: firstEvent?.urlPath ?? null,
    referrerDomain: firstEvent?.referrerDomain ?? null,
    utmSource: firstEvent?.utmSource ?? null,
    utmMedium: firstEvent?.utmMedium ?? null,
    utmCampaign: firstEvent?.utmCampaign ?? null,
  };
}

export async function deleteSession(websiteId: string, sessionId: string) {
  const session = await prisma.session.findFirst({ where: { id: sessionId, websiteId } });
  if (!session) throw notFound("Session not found");
  await prisma.session.delete({ where: { id: sessionId } });
  return { ok: true };
}

export async function sessionActivity(websiteId: string, sessionId: string, params: URLSearchParams) {
  const session = await prisma.session.findFirst({ where: { id: sessionId, websiteId } });
  if (!session) throw notFound("Session not found");
  const { page, pageSize, offset } = parsePaging(params, 50);
  const [events, count] = await Promise.all([
    prisma.websiteEvent.findMany({
      where: { websiteId, sessionId },
      orderBy: { createdAt: params.get("sortDescending") === "false" ? "asc" : "desc" },
      skip: offset, take: pageSize,
      include: { data: true },
    }),
    prisma.websiteEvent.count({ where: { websiteId, sessionId } }),
  ]);
  return {
    data: events.map((e) => ({
      id: e.id, createdAt: e.createdAt, eventType: e.eventType, eventName: e.eventName,
      urlPath: e.urlPath, pageTitle: e.pageTitle, referrerDomain: e.referrerDomain,
      tag: e.tag, visitId: e.visitId,
      properties: e.data.map(shapeProperty),
    })),
    count, page, pageSize,
  };
}

export function shapeProperty(row: {
  dataKey: string; stringValue: string | null; numberValue: number | null;
  dateValue: Date | null; dataType: number;
}) {
  let value: unknown = row.stringValue;
  if (row.dataType === 2) value = row.numberValue;
  else if (row.dataType === 3) value = row.stringValue === "true";
  else if (row.dataType === 4) value = row.dateValue;
  else if (row.dataType === 5) {
    try { value = JSON.parse(row.stringValue || "[]"); } catch { value = row.stringValue; }
  }
  return { key: row.dataKey, value, dataType: row.dataType };
}

export async function sessionProperties(websiteId: string, sessionId: string) {
  const session = await prisma.session.findFirst({ where: { id: sessionId, websiteId } });
  if (!session) throw notFound("Session not found");
  const rows = await prisma.sessionData.findMany({
    where: { websiteId, sessionId }, orderBy: { dataKey: "asc" },
  });
  return rows.map(shapeProperty);
}

// ---------- Property explorer (event data and session data) ----------

type Scope = "event" | "session";

function scopeTables(scope: Scope) {
  return scope === "event"
    ? { table: "event_data", join: "d.website_event_id = e.id" }
    : { table: "session_data", join: "d.session_id = e.session_id" };
}

async function propertyWhere(
  scope: Scope, websiteId: string, range: Range, params: URLSearchParams, resetAt?: Date | null,
) {
  const { where, values } = await buildWhere(websiteId, range, params, resetAt);
  const { table, join } = scopeTables(scope);
  const clauses = [where];
  const eventName = params.get("event");
  // The event name filter is already applied by buildWhere via the legacy
  // dimension params, so only the property key needs adding here.
  void eventName;
  const key = params.get("property") || params.get("key");
  if (key) {
    values.push(key);
    clauses.push(`d.data_key = $${values.length}`);
  }
  return {
    from: `FROM ${table} d
           JOIN website_event e ON e.website_id = d.website_id AND ${join}
           JOIN session s ON s.id = e.session_id`,
    where: clauses.join(" AND "),
    values,
  };
}

export async function listEventData(websiteId: string, range: Range, params: URLSearchParams, resetAt?: Date | null) {
  const { page, pageSize, offset } = parsePaging(params);
  const { from, where, values } = await propertyWhere("event", websiteId, range, params, resetAt);
  const search = params.get("search") || "";
  const searchClause = search
    ? ` AND (d.data_key ILIKE $${values.length + 1} OR d.string_value ILIKE $${values.length + 1} OR e.event_name ILIKE $${values.length + 1})`
    : "";
  const allValues = search ? [...values, `%${search}%`] : values;
  const [rows, countRows] = await Promise.all([
    prisma.$queryRawUnsafe<Record<string, unknown>[]>(
      `SELECT d.id, d.data_key AS key, d.string_value AS "stringValue", d.number_value AS "numberValue",
              d.date_value AS "dateValue", d.data_type AS "dataType",
              e.id AS "eventId", e.event_name AS "eventName", e.url_path AS "urlPath",
              e.created_at AS "createdAt", e.session_id AS "sessionId"
       ${from} WHERE ${where}${searchClause}
       ORDER BY e.created_at DESC LIMIT ${pageSize} OFFSET ${offset}`,
      ...allValues,
    ),
    prisma.$queryRawUnsafe<{ count: bigint }[]>(
      `SELECT COUNT(*)::bigint AS count ${from} WHERE ${where}${searchClause}`, ...allValues,
    ),
  ]);
  return {
    data: rows.map((r) => ({
      id: r.id, eventId: r.eventId, eventName: r.eventName, urlPath: r.urlPath,
      createdAt: r.createdAt, sessionId: r.sessionId,
      ...shapeProperty(r as never),
    })),
    count: num(countRows[0].count), page, pageSize,
  };
}

export async function eventDataById(websiteId: string, eventId: string) {
  const event = await prisma.websiteEvent.findFirst({
    where: { id: eventId, websiteId }, include: { data: true },
  });
  if (!event) throw notFound("Event not found");
  return {
    id: event.id, eventName: event.eventName, eventType: event.eventType,
    urlPath: event.urlPath, createdAt: event.createdAt, sessionId: event.sessionId,
    properties: event.data.map(shapeProperty),
  };
}

export async function propertyEvents(websiteId: string, range: Range, params: URLSearchParams, resetAt?: Date | null) {
  const { from, where, values } = await propertyWhere("event", websiteId, range, params, resetAt);
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT e.event_name AS name, COUNT(DISTINCT e.id)::bigint AS events,
            COUNT(*)::bigint AS properties
     ${from} WHERE ${where} AND e.event_name IS NOT NULL
     GROUP BY e.event_name ORDER BY events DESC LIMIT 100`,
    ...values,
  );
  return rows.map((r) => ({ name: String(r.name), events: num(r.events), properties: num(r.properties) }));
}

export async function propertyFields(
  scope: Scope, websiteId: string, range: Range, params: URLSearchParams, resetAt?: Date | null,
) {
  const { from, where, values } = await propertyWhere(scope, websiteId, range, params, resetAt);
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT d.data_key AS key, d.data_type AS "dataType", COUNT(*)::bigint AS count,
            COUNT(DISTINCT e.session_id)::bigint AS visitors
     ${from} WHERE ${where}
     GROUP BY d.data_key, d.data_type ORDER BY count DESC LIMIT 100`,
    ...values,
  );
  return rows.map((r) => ({
    key: String(r.key), dataType: num(r.dataType), count: num(r.count), visitors: num(r.visitors),
  }));
}

export async function propertyValues(
  scope: Scope, websiteId: string, range: Range, params: URLSearchParams, resetAt?: Date | null,
) {
  const key = params.get("property") || params.get("key");
  if (!key) throw badRequest("A property key is required");
  const { from, where, values } = await propertyWhere(scope, websiteId, range, params, resetAt);
  const limit = Math.min(Math.max(Number(params.get("limit") || 20), 1), 200);
  const countExpr = scope === "session" ? "COUNT(DISTINCT e.session_id)" : "COUNT(*)";
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT COALESCE(d.string_value, d.number_value::text, d.date_value::text, '') AS value,
            d.data_type AS "dataType", ${countExpr}::bigint AS count,
            COUNT(DISTINCT e.session_id)::bigint AS visitors
     ${from} WHERE ${where}
     GROUP BY value, d.data_type ORDER BY count DESC LIMIT ${limit}`,
    ...values,
  );
  return rows.map((r) => ({
    value: String(r.value), dataType: num(r.dataType), count: num(r.count), visitors: num(r.visitors),
  }));
}

export async function propertyStats(
  scope: Scope, websiteId: string, range: Range, params: URLSearchParams, resetAt?: Date | null,
) {
  const { from, where, values } = await propertyWhere(scope, websiteId, range, params, resetAt);
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT COUNT(*)::bigint AS properties,
            COUNT(DISTINCT d.data_key)::bigint AS keys,
            COUNT(DISTINCT e.id)::bigint AS events,
            COUNT(DISTINCT e.session_id)::bigint AS visitors
     ${from} WHERE ${where}`,
    ...values,
  );
  return {
    properties: num(rows[0].properties), keys: num(rows[0].keys),
    events: num(rows[0].events), visitors: num(rows[0].visitors),
  };
}

export async function propertyPivot(
  scope: Scope, websiteId: string, range: Range, params: URLSearchParams, resetAt?: Date | null,
) {
  const key = params.get("property") || params.get("key");
  if (!key) throw badRequest("A property key is required");
  const { from, where, values } = await propertyWhere(scope, websiteId, range, params, resetAt);
  const limit = Math.min(Math.max(Number(params.get("limit") || 20), 1), 200);
  const countExpr = scope === "session" ? "COUNT(DISTINCT e.session_id)" : "COUNT(*)";
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT COALESCE(d.string_value, d.number_value::text, '') AS value,
            ${countExpr}::bigint AS count,
            COUNT(DISTINCT e.session_id)::bigint AS visitors,
            COUNT(DISTINCT e.visit_id)::bigint AS visits,
            COALESCE(SUM(d.number_value), 0)::float AS total,
            COALESCE(AVG(d.number_value), 0)::float AS average
     ${from} WHERE ${where}
     GROUP BY value ORDER BY count DESC LIMIT ${limit}`,
    ...values,
  );
  return rows.map((r) => ({
    value: String(r.value || "(empty)"), count: num(r.count),
    visitors: num(r.visitors), visits: num(r.visits),
    total: Math.round(num(r.total) * 100) / 100,
    average: Math.round(num(r.average) * 100) / 100,
  }));
}

export async function propertySeries(
  scope: Scope, websiteId: string, range: Range, params: URLSearchParams, resetAt?: Date | null,
) {
  const key = params.get("property") || params.get("key");
  if (!key) throw badRequest("A property key is required");
  const { from, where, values } = await propertyWhere(scope, websiteId, range, params, resetAt);
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT date_trunc('${range.unit}', e.created_at AT TIME ZONE $${values.length + 1}) AS bucket,
            COALESCE(d.string_value, d.number_value::text, '') AS value,
            COUNT(*)::bigint AS count
     ${from} WHERE ${where}
     GROUP BY bucket, value ORDER BY bucket, count DESC`,
    ...values, range.timezone,
  );
  return rows.map((r) => ({
    x: new Date(r.bucket as Date).toISOString(), value: String(r.value), count: num(r.count),
  }));
}

export async function propertyDateSeries(
  scope: Scope, websiteId: string, range: Range, params: URLSearchParams, resetAt?: Date | null,
) {
  const key = params.get("property") || params.get("key");
  if (!key) throw badRequest("A property key is required");
  const { from, where, values } = await propertyWhere(scope, websiteId, range, params, resetAt);
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT date_trunc('${range.unit}', d.date_value AT TIME ZONE $${values.length + 1}) AS bucket,
            COUNT(*)::bigint AS count
     ${from} WHERE ${where} AND d.date_value IS NOT NULL
     GROUP BY bucket ORDER BY bucket`,
    ...values, range.timezone,
  );
  return rows.map((r) => ({ x: new Date(r.bucket as Date).toISOString(), count: num(r.count) }));
}

export async function propertyNumericSeries(
  scope: Scope, websiteId: string, range: Range, params: URLSearchParams, resetAt?: Date | null,
) {
  const key = params.get("property") || params.get("key");
  if (!key) throw badRequest("A property key is required");
  const { from, where, values } = await propertyWhere(scope, websiteId, range, params, resetAt);
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT date_trunc('${range.unit}', e.created_at AT TIME ZONE $${values.length + 1}) AS bucket,
            COALESCE(SUM(d.number_value), 0)::float AS total,
            COALESCE(AVG(d.number_value), 0)::float AS average,
            COUNT(*)::bigint AS count
     ${from} WHERE ${where} AND d.number_value IS NOT NULL
     GROUP BY bucket ORDER BY bucket`,
    ...values, range.timezone,
  );
  return rows.map((r) => ({
    x: new Date(r.bucket as Date).toISOString(),
    total: Math.round(num(r.total) * 100) / 100,
    average: Math.round(num(r.average) * 100) / 100,
    count: num(r.count),
  }));
}

export async function propertyNumericStats(
  scope: Scope, websiteId: string, range: Range, params: URLSearchParams, resetAt?: Date | null,
) {
  const key = params.get("property") || params.get("key");
  if (!key) throw badRequest("A property key is required");
  const { from, where, values } = await propertyWhere(scope, websiteId, range, params, resetAt);
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT COUNT(*)::bigint AS count,
            COALESCE(MIN(d.number_value), 0)::float AS min,
            COALESCE(MAX(d.number_value), 0)::float AS max,
            COALESCE(SUM(d.number_value), 0)::float AS total,
            COALESCE(AVG(d.number_value), 0)::float AS average,
            COALESCE(percentile_cont(0.5) WITHIN GROUP (ORDER BY d.number_value), 0)::float AS median
     ${from} WHERE ${where} AND d.number_value IS NOT NULL`,
    ...values,
  );
  const round = (v: unknown) => Math.round(num(v) * 100) / 100;
  return {
    count: num(rows[0].count), min: round(rows[0].min), max: round(rows[0].max),
    total: round(rows[0].total), average: round(rows[0].average), median: round(rows[0].median),
  };
}

export async function propertyArraySeries(
  scope: Scope, websiteId: string, range: Range, params: URLSearchParams, resetAt?: Date | null,
) {
  const key = params.get("property") || params.get("key");
  if (!key) throw badRequest("A property key is required");
  const { from, where, values } = await propertyWhere(scope, websiteId, range, params, resetAt);
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT date_trunc('${range.unit}', e.created_at AT TIME ZONE $${values.length + 1}) AS bucket,
            item AS value, COUNT(*)::bigint AS count
     ${from}
     CROSS JOIN LATERAL jsonb_array_elements_text(
       CASE WHEN d.string_value ~ '^\\s*\\[' THEN d.string_value::jsonb ELSE '[]'::jsonb END
     ) AS item
     WHERE ${where} AND d.data_type = 5
     GROUP BY bucket, item ORDER BY bucket, count DESC`,
    ...values, range.timezone,
  );
  return rows.map((r) => ({
    x: new Date(r.bucket as Date).toISOString(), value: String(r.value), count: num(r.count),
  }));
}
