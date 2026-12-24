import { z } from "zod";
import { prisma } from "../db";
import { badRequest, notFound } from "../errors";
import { mapChunked } from "../parallel";
import { buildWhere, bucketSeries, METRIC_COLUMNS, ownColumn, parsePaging, parseRange, Range } from "./index";

// Saved reports (goals and funnels) plus the computed report reads:
// journeys, retention, attribution, breakdown, UTM, revenue, performance,
// and chart annotations. Every read honours the common range and filters.

type WebsiteRef = { id: string; resetAt: Date | null };

const propertyFilter = z.object({
  scope: z.enum(["event", "session"]).default("event"),
  key: z.string().trim().min(1).max(100),
  operator: z.string().min(1).max(30).default("eq"),
  value: z.string().max(500).optional(),
});

const stepSchema = z.object({
  type: z.enum(["page", "event"]),
  value: z.string().trim().min(1).max(500),
  propertyFilters: z.array(propertyFilter).max(10).optional(),
});

const goalSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).optional(),
  parameters: z.object({
    actionType: z.enum(["page", "event"]),
    value: z.string().trim().min(1).max(500),
    // Money value of one conversion, tied to tracked revenue in stats.
    valueAmount: z.number().min(0).max(1000000000).optional(),
    currency: z.string().trim().length(3).regex(/^[A-Za-z]{3}$/)
      .transform((value) => value.toUpperCase()).optional(),
    startDate: z.string().max(40).optional(),
    endDate: z.string().max(40).optional(),
  }),
});

const funnelSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).optional(),
  parameters: z.object({
    steps: z.array(stepSchema).min(2).max(8),
    windowDays: z.number().int().min(1).max(365).default(30),
  }),
});

export type GoalParameters = z.infer<typeof goalSchema>["parameters"];
export type FunnelParameters = z.infer<typeof funnelSchema>["parameters"];
export type ReportStep = z.infer<typeof stepSchema>;

function shapeReport(row: {
  id: string; websiteId: string; type: string; name: string;
  description: string | null; parameters: unknown; createdAt: Date; updatedAt: Date;
}) {
  return {
    id: row.id, websiteId: row.websiteId, type: row.type, name: row.name,
    description: row.description, parameters: row.parameters,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
  };
}

async function listReports(websiteId: string, type: string) {
  const rows = await prisma.report.findMany({
    where: { websiteId, type }, orderBy: { createdAt: "asc" }, take: 1000,
  });
  return rows.map(shapeReport);
}

async function getReportRow(websiteId: string, type: string, id: string) {
  const row = await prisma.report.findFirst({ where: { id, websiteId, type } });
  if (!row) throw notFound(type === "goal" ? "Goal not found" : "Funnel not found");
  return row;
}

export const listGoals = (websiteId: string) => listReports(websiteId, "goal");
export const listFunnels = (websiteId: string) => listReports(websiteId, "funnel");

export async function createGoal(websiteId: string, userId: string, body: Record<string, unknown>) {
  const parsed = goalSchema.safeParse(body);
  if (!parsed.success) throw badRequest("A goal needs a name, an action type and a value to match");
  const row = await prisma.report.create({
    data: {
      websiteId, userId, type: "goal", name: parsed.data.name,
      description: parsed.data.description || null, parameters: parsed.data.parameters,
    },
  });
  return shapeReport(row);
}

export async function createFunnel(websiteId: string, userId: string, body: Record<string, unknown>) {
  const parsed = funnelSchema.safeParse(body);
  if (!parsed.success) throw badRequest("A funnel needs a name and 2 to 8 ordered steps");
  const row = await prisma.report.create({
    data: {
      websiteId, userId, type: "funnel", name: parsed.data.name,
      description: parsed.data.description || null, parameters: parsed.data.parameters,
    },
  });
  return shapeReport(row);
}

export async function getGoal(websiteId: string, id: string) {
  return shapeReport(await getReportRow(websiteId, "goal", id));
}

export async function getFunnel(websiteId: string, id: string) {
  return shapeReport(await getReportRow(websiteId, "funnel", id));
}

export async function updateGoal(websiteId: string, id: string, body: Record<string, unknown>) {
  await getReportRow(websiteId, "goal", id);
  const parsed = goalSchema.safeParse(body);
  if (!parsed.success) throw badRequest("A goal needs a name, an action type and a value to match");
  const row = await prisma.report.update({
    where: { id },
    data: {
      name: parsed.data.name, description: parsed.data.description || null,
      parameters: parsed.data.parameters,
    },
  });
  return shapeReport(row);
}

export async function updateFunnel(websiteId: string, id: string, body: Record<string, unknown>) {
  await getReportRow(websiteId, "funnel", id);
  const parsed = funnelSchema.safeParse(body);
  if (!parsed.success) throw badRequest("A funnel needs a name and 2 to 8 ordered steps");
  const row = await prisma.report.update({
    where: { id },
    data: {
      name: parsed.data.name, description: parsed.data.description || null,
      parameters: parsed.data.parameters,
    },
  });
  return shapeReport(row);
}

export async function deleteGoal(websiteId: string, id: string) {
  await getReportRow(websiteId, "goal", id);
  await prisma.report.delete({ where: { id } });
  return { ok: true };
}

export async function deleteFunnel(websiteId: string, id: string) {
  await getReportRow(websiteId, "funnel", id);
  await prisma.report.delete({ where: { id } });
  return { ok: true };
}

// Sessions that pass the common filters in the range. Report math then runs
// over those sessions only, so filters never distort the steps themselves.
async function filteredSessionIds(website: WebsiteRef, range: Range, params: URLSearchParams) {
  const { where, values } = await buildWhere(website.id, range, params, website.resetAt);
  const rows = await prisma.$queryRawUnsafe<{ session_id: string }[]>(
    `SELECT DISTINCT e.session_id FROM website_event e
     JOIN session s ON s.id = e.session_id WHERE ${where}`,
    ...values,
  );
  return rows.map((r) => r.session_id);
}

type RawEvent = {
  id: string; session_id: string; visit_id: string; url_path: string | null;
  event_type: number; event_name: string | null; created_at: Date;
  referrer_domain: string | null; utm_source: string | null; utm_medium: string | null;
  utm_campaign: string | null; utm_term: string | null; utm_content: string | null;
};

async function eventsForSessions(
  websiteId: string, sessionIds: string[], start: Date, end: Date, types: number[],
) {
  if (!sessionIds.length) return [] as RawEvent[];
  return prisma.$queryRawUnsafe<RawEvent[]>(
    `SELECT e.id, e.session_id, e.visit_id, e.url_path, e.event_type, e.event_name,
            e.created_at, e.referrer_domain, e.utm_source, e.utm_medium,
            e.utm_campaign, e.utm_term, e.utm_content
     FROM website_event e
     WHERE e.website_id = $1::uuid AND e.session_id = ANY($2::uuid[])
       AND e.created_at >= $3 AND e.created_at <= $4 AND e.event_type = ANY($5::int[])
     ORDER BY e.session_id, e.created_at, e.id`,
    websiteId, sessionIds, start, end, types,
  );
}

function matchesStep(event: RawEvent, step: ReportStep) {
  if (step.value === "*") return event.event_type === (step.type === "page" ? 1 : 2);
  return step.type === "page"
    ? event.event_type === 1 && event.url_path === step.value
    : event.event_type === 2 && event.event_name === step.value;
}

async function stepPropertyOk(events: RawEvent[], steps: ReportStep[], websiteId: string) {
  const keys = [...new Set(steps.flatMap((s) => (s.propertyFilters || []).map((f) => f.key)))];
  if (!keys.length) return () => true;
  const rows = await prisma.eventData.findMany({
    where: { websiteId, dataKey: { in: keys }, websiteEventId: { in: events.map((e) => e.id) } },
    select: { websiteEventId: true, dataKey: true, stringValue: true, numberValue: true },
  });
  const byEvent = new Map<string, Map<string, string>>();
  for (const row of rows) {
    if (!byEvent.has(row.websiteEventId)) byEvent.set(row.websiteEventId, new Map());
    byEvent.get(row.websiteEventId)?.set(
      row.dataKey, row.stringValue ?? (row.numberValue !== null ? String(row.numberValue) : ""),
    );
  }
  return (event: RawEvent, step: ReportStep) => (step.propertyFilters || []).every((filter) => {
    const actual = byEvent.get(event.id)?.get(filter.key);
    if (filter.operator === "set") return actual !== undefined;
    if (filter.operator === "not-set") return actual === undefined;
    if (actual === undefined) return false;
    const expected = filter.value ?? "";
    switch (filter.operator) {
      case "eq": return actual === expected;
      case "neq": return actual !== expected;
      case "contains": return actual.toLowerCase().includes(expected.toLowerCase());
      case "does-not-contain": return !actual.toLowerCase().includes(expected.toLowerCase());
      case "gt": return Number(actual) > Number(expected);
      case "lt": return Number(actual) < Number(expected);
      case "gte": return Number(actual) >= Number(expected);
      case "lte": return Number(actual) <= Number(expected);
      default: return actual === expected;
    }
  });
}

function goalRange(parameters: GoalParameters, params: URLSearchParams): Range {
  if (params.get("startAt") || params.get("period") || params.get("startDate")) {
    return parseRange(params);
  }
  if (parameters.startDate || parameters.endDate) {
    const end = parameters.endDate ? new Date(parameters.endDate) : new Date();
    const start = parameters.startDate
      ? new Date(parameters.startDate)
      : new Date(end.getTime() - 30 * 86400000);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
      throw badRequest("Invalid goal date range");
    }
    const spanDays = (end.getTime() - start.getTime()) / 86400000;
    return { start, end, unit: spanDays > 120 ? "month" : "day", timezone: params.get("timezone") || "UTC" };
  }
  return parseRange(params);
}

async function goalStatsFor(
  website: WebsiteRef, goal: { id: string; name: string; parameters: unknown },
  params: URLSearchParams,
) {
  const parameters = goal.parameters as GoalParameters;
  const range = goalRange(parameters, params);
  const sessionIds = await filteredSessionIds(website, range, params);
  const events = await eventsForSessions(website.id, sessionIds, range.start, range.end, [1, 2]);
  const step: ReportStep = { type: parameters.actionType, value: parameters.value };
  const hits = events.filter((e) => matchesStep(e, step));
  const converters = new Set(hits.map((e) => e.session_id));
  const buckets = new Map<number, { bucket: Date; conversions: number; visitors: Set<string> }>();
  for (const hit of hits) {
    const at = new Date(hit.created_at);
    const bucket = new Date(at);
    if (range.unit === "month") bucket.setDate(1);
    bucket.setHours(0, 0, 0, 0);
    const key = bucket.getTime();
    if (!buckets.has(key)) buckets.set(key, { bucket, conversions: 0, visitors: new Set() });
    const entry = buckets.get(key) as { bucket: Date; conversions: number; visitors: Set<string> };
    entry.conversions += 1;
    entry.visitors.add(hit.session_id);
  }
  // Revenue tied to this goal: what converting visitors actually spent in
  // the range, what the conversion events themselves carried, and the
  // configured value of the conversions when the operator set one.
  const currency = parameters.currency || "USD";
  const [trackedRows, directRows] = await Promise.all([
    converters.size
      ? prisma.revenue.groupBy({
          by: ["currency"],
          where: {
            websiteId: website.id, sessionId: { in: [...converters] },
            createdAt: { gte: range.start, lte: range.end },
          },
          _sum: { revenue: true },
        })
      : Promise.resolve([]),
    hits.length
      ? prisma.revenue.groupBy({
          by: ["currency"],
          where: { websiteId: website.id, eventId: { in: hits.map((hit) => hit.id) } },
          _sum: { revenue: true },
        })
      : Promise.resolve([]),
  ]);
  const sumFor = (rows: { currency: string; _sum: { revenue: number | null } }[]) =>
    Math.round((rows.find((row) => row.currency === currency)?._sum.revenue || 0) * 100) / 100;
  const valuePerConversion = parameters.valueAmount ?? null;
  const goalValue = valuePerConversion !== null
    ? Math.round(hits.length * valuePerConversion * 100) / 100 : null;
  const trend = bucketSeries(
    [...buckets.values()].map((b) => ({ bucket: b.bucket, conversions: b.conversions, visitors: b.visitors.size })),
    range,
    (row, x) => ({ x, conversions: row ? row.conversions : 0, visitors: row ? row.visitors : 0 }),
  );
  return {
    id: goal.id, name: goal.name, parameters,
    conversions: hits.length,
    visitors: converters.size,
    totalVisitors: sessionIds.length,
    conversionRate: sessionIds.length
      ? Math.round((converters.size / sessionIds.length) * 1000) / 10 : 0,
    revenue: {
      currency,
      tracked: sumFor(trackedRows),
      direct: sumFor(directRows),
      valuePerConversion,
      goalValue,
      valuePerVisitor: goalValue !== null && sessionIds.length
        ? Math.round((goalValue / sessionIds.length) * 100) / 100 : null,
    },
    trend,
  };
}

export async function goalStats(website: WebsiteRef, id: string, params: URLSearchParams) {
  const goal = await getReportRow(website.id, "goal", id);
  return goalStatsFor(website, goal, params);
}

export async function allGoalStats(website: WebsiteRef, params: URLSearchParams) {
  const goals = await prisma.report.findMany({
    where: { websiteId: website.id, type: "goal" }, orderBy: { createdAt: "asc" }, take: 1000,
  });
  return mapChunked(goals, 10, (goal) => goalStatsFor(website, goal, params));
}

async function funnelStatsFor(
  website: WebsiteRef, funnel: { id: string | null; name: string; parameters: unknown },
  params: URLSearchParams, windowMinutes?: number,
) {
  const parameters = funnel.parameters as FunnelParameters;
  const range = parseRange(params);
  const sessionIds = await filteredSessionIds(website, range, params);
  const events = await eventsForSessions(website.id, sessionIds, range.start, range.end, [1, 2]);
  const propertyOk = await stepPropertyOk(events, parameters.steps, website.id);
  const bySession = new Map<string, RawEvent[]>();
  for (const event of events) {
    if (!bySession.has(event.session_id)) bySession.set(event.session_id, []);
    bySession.get(event.session_id)?.push(event);
  }
  const reached = parameters.steps.map(() => 0);
  const windowMs = windowMinutes !== undefined
    ? windowMinutes * 60000
    : (parameters.windowDays || 30) * 86400000;
  for (const sessionEvents of bySession.values()) {
    let stepIndex = 0;
    let firstAt: number | null = null;
    for (const event of sessionEvents) {
      if (stepIndex >= parameters.steps.length) break;
      const step = parameters.steps[stepIndex];
      if (!matchesStep(event, step) || !propertyOk(event, step)) continue;
      const at = new Date(event.created_at).getTime();
      if (firstAt === null) firstAt = at;
      if (at - firstAt > windowMs) break;
      reached[stepIndex] += 1;
      stepIndex += 1;
    }
  }
  const first = reached[0] || 0;
  return {
    id: funnel.id, name: funnel.name, parameters,
    totalVisitors: sessionIds.length,
    steps: parameters.steps.map((step, i) => ({
      type: step.type, value: step.value,
      visitors: reached[i],
      conversionFromFirst: first ? Math.round((reached[i] / first) * 1000) / 10 : 0,
      conversionFromPrevious: i === 0
        ? 100
        : reached[i - 1] ? Math.round((reached[i] / reached[i - 1]) * 1000) / 10 : 0,
      dropoff: i === 0 ? 0 : reached[i - 1] - reached[i],
    })),
    overallConversion: first
      ? Math.round((reached[reached.length - 1] / first) * 1000) / 10 : 0,
  };
}

export async function funnelStats(website: WebsiteRef, id: string, params: URLSearchParams) {
  const funnel = await getReportRow(website.id, "funnel", id);
  return funnelStatsFor(website, funnel, params);
}

const adhocStepSchema = z.array(z.object({
  type: z.enum(["path", "page", "event"]),
  value: z.string().trim().min(1).max(500),
  propertyFilters: z.array(propertyFilter).max(10).optional(),
})).min(2).max(8);

// With a steps parameter this computes one ad-hoc funnel from the steps
// and window given in the request (window is in minutes). Without it, it
// returns stats for every saved funnel.
export async function allFunnelStats(website: WebsiteRef, params: URLSearchParams) {
  const rawSteps = params.get("steps");
  if (rawSteps) {
    let parsedSteps: unknown;
    try { parsedSteps = JSON.parse(rawSteps); } catch { throw badRequest("Invalid steps parameter"); }
    const parsed = adhocStepSchema.safeParse(parsedSteps);
    if (!parsed.success) throw badRequest("A funnel needs 2 to 8 ordered steps");
    const windowRaw = params.get("window");
    const windowMinutes = windowRaw === null ? 60 : Number(windowRaw);
    if (!Number.isInteger(windowMinutes) || windowMinutes < 1 || windowMinutes > 43200) {
      throw badRequest("Window must be a whole number of minutes between 1 and 43200");
    }
    const steps = parsed.data.map((step) => ({
      type: step.type === "event" ? "event" as const : "page" as const,
      value: step.value, propertyFilters: step.propertyFilters,
    }));
    const result = await funnelStatsFor(
      website, { id: null, name: "Ad-hoc funnel", parameters: { steps, windowDays: 0 } },
      params, windowMinutes,
    );
    return { ...result, windowMinutes };
  }
  const funnels = await prisma.report.findMany({
    where: { websiteId: website.id, type: "funnel" }, orderBy: { createdAt: "asc" }, take: 1000,
  });
  return mapChunked(funnels, 10, (funnel) => funnelStatsFor(website, funnel, params));
}

export async function journeys(website: WebsiteRef, params: URLSearchParams) {
  const range = parseRange(params);
  const stepCount = Math.min(7, Math.max(2, Number(params.get("steps") || 4) || 4));
  const startStep = params.get("startStep") || params.get("start") || "";
  const endStep = params.get("endStep") || params.get("end") || "";
  const sessionIds = await filteredSessionIds(website, range, params);
  const events = await eventsForSessions(website.id, sessionIds, range.start, range.end, [1, 2]);
  const byVisit = new Map<string, { label: string; kind: string; session: string }[]>();
  for (const event of events) {
    const label = event.event_type === 1 ? event.url_path || "/" : event.event_name || "event";
    const kind = event.event_type === 1 ? "page" : "event";
    if (!byVisit.has(event.visit_id)) byVisit.set(event.visit_id, []);
    const sequence = byVisit.get(event.visit_id) as { label: string; kind: string; session: string }[];
    if (sequence.length && sequence[sequence.length - 1].label === label) continue;
    sequence.push({ label, kind, session: event.session_id });
  }
  const pathCounts = new Map<string, { labels: string[]; visits: number; sessions: Set<string> }>();
  const columnNodes: Map<string, { label: string; kind: string; visits: number; sessions: Set<string> }>[] =
    Array.from({ length: stepCount }, () => new Map());
  let totalVisits = 0;
  for (const sequence of byVisit.values()) {
    let slice = sequence;
    if (startStep) {
      const index = sequence.findIndex((s) => s.label === startStep);
      if (index < 0) continue;
      slice = sequence.slice(index);
    }
    if (endStep && !slice.some((s) => s.label === endStep)) continue;
    if (slice.length < 2) continue;
    totalVisits += 1;
    const labels = slice.slice(0, stepCount).map((s) => s.label);
    const key = labels.join(" > ");
    if (!pathCounts.has(key)) pathCounts.set(key, { labels, visits: 0, sessions: new Set() });
    const entry = pathCounts.get(key) as { labels: string[]; visits: number; sessions: Set<string> };
    entry.visits += 1;
    entry.sessions.add(slice[0].session);
    slice.slice(0, stepCount).forEach((node, i) => {
      const map = columnNodes[i];
      if (!map.has(node.label)) {
        map.set(node.label, { label: node.label, kind: node.kind, visits: 0, sessions: new Set() });
      }
      const cell = map.get(node.label) as { label: string; kind: string; visits: number; sessions: Set<string> };
      cell.visits += 1;
      cell.sessions.add(node.session);
    });
  }
  return {
    steps: stepCount, start: startStep || null, end: endStep || null, totalVisits,
    columns: columnNodes.map((map, i) => ({
      step: i + 1,
      nodes: [...map.values()]
        .sort((a, b) => b.visits - a.visits).slice(0, 8)
        .map((n) => ({
          label: n.label, kind: n.kind, visits: n.visits, visitors: n.sessions.size,
          share: totalVisits ? Math.round((n.visits / totalVisits) * 1000) / 10 : 0,
        })),
    })),
    paths: [...pathCounts.values()]
      .sort((a, b) => b.visits - a.visits).slice(0, 20)
      .map((p) => ({ labels: p.labels, visits: p.visits, visitors: p.sessions.size })),
    journeys: [...pathCounts.values()]
      .sort((a, b) => b.visits - a.visits).slice(0, 20)
      .map((p) => ({ steps: p.labels, visits: p.visits, visitors: p.sessions.size })),
  };
}

export async function retention(website: WebsiteRef, params: URLSearchParams) {
  const range = parseRange(params);
  const unit = params.get("unit") === "day" ? "day" : "week";
  const periodMs = unit === "day" ? 86400000 : 7 * 86400000;
  const maxOffset = unit === "day" ? 13 : 7;
  const sessionIds = await filteredSessionIds(website, range, params);
  if (!sessionIds.length) return { unit, cohorts: [], identifiedVisitors: 0 };

  // Identified visitors are one person across sessions and devices:
  // every session carrying the same distinct id, on the session row or
  // through an identify link, merges into a single visitor. Anonymous
  // visitors fall back to their session, the same rule monthly
  // cohorts already use.
  const sessionRows = await prisma.session.findMany({
    where: { id: { in: sessionIds } },
    select: { id: true, distinctId: true },
  });
  const distinctIds = [...new Set(sessionRows
    .map((row) => row.distinctId).filter((id): id is string => Boolean(id)))];
  const linkRows = await prisma.sessionLink.findMany({
    where: {
      websiteId: website.id,
      OR: [
        { sessionId: { in: sessionIds } },
        ...(distinctIds.length ? [{ distinctId: { in: distinctIds } }] : []),
      ],
    },
    select: { sessionId: true, distinctId: true },
    take: 50000,
  });
  for (const link of linkRows) {
    if (!distinctIds.includes(link.distinctId)) distinctIds.push(link.distinctId);
  }
  const mergedRows = distinctIds.length
    ? await prisma.session.findMany({
      where: { websiteId: website.id, distinctId: { in: distinctIds } },
      select: { id: true, distinctId: true },
      take: 50000,
    })
    : [];
  const visitorOf = new Map<string, string>();
  for (const row of [...sessionRows, ...mergedRows]) {
    visitorOf.set(row.id, row.distinctId
      ? `d:${row.distinctId}` : `s:${row.id}`);
  }
  for (const link of linkRows) {
    visitorOf.set(link.sessionId, `d:${link.distinctId}`);
  }
  const allSessionIds = [...visitorOf.keys()];
  const identifiedVisitors = new Set(
    [...visitorOf.values()].filter((key) => key.startsWith("d:")),
  ).size;

  // First seen is looked up over all stored history so a cohort is the
  // visitor's real first period, not just their first inside the range.
  // For an identified visitor that is the first event on any of their
  // sessions, whichever device it came from.
  const rows = await prisma.$queryRawUnsafe<{ session_id: string; first_at: Date }[]>(
    `SELECT session_id, MIN(created_at) AS first_at FROM website_event
     WHERE website_id = $1::uuid AND session_id = ANY($2::uuid[]) GROUP BY session_id`,
    website.id, allSessionIds,
  );
  const firstSeen = new Map<string, number>();
  for (const row of rows) {
    const visitor = visitorOf.get(row.session_id);
    if (!visitor) continue;
    const at = new Date(row.first_at).getTime();
    if (!firstSeen.has(visitor) || at < (firstSeen.get(visitor) as number)) {
      firstSeen.set(visitor, at);
    }
  }
  const periodStart = (time: number) => {
    const date = new Date(time);
    date.setHours(0, 0, 0, 0);
    if (unit === "week") {
      const day = (date.getDay() + 6) % 7;
      date.setDate(date.getDate() - day);
    }
    return date.getTime();
  };
  const cohorts = new Map<number, { size: Set<string>; returns: Map<number, Set<string>> }>();
  for (const [visitor, first] of firstSeen) {
    const cohort = periodStart(first);
    if (cohort < periodStart(range.start.getTime()) || cohort > range.end.getTime()) continue;
    if (!cohorts.has(cohort)) cohorts.set(cohort, { size: new Set(), returns: new Map() });
    cohorts.get(cohort)?.size.add(visitor);
  }
  const earliestCohort = cohorts.size ? Math.min(...cohorts.keys()) : range.start.getTime();
  const events = await eventsForSessions(
    website.id, allSessionIds, new Date(earliestCohort), range.end, [1, 2],
  );
  for (const event of events) {
    const visitor = visitorOf.get(event.session_id);
    if (!visitor) continue;
    const first = firstSeen.get(visitor);
    if (first === undefined) continue;
    const cohort = periodStart(first);
    const entry = cohorts.get(cohort);
    if (!entry || !entry.size.has(visitor)) continue;
    const offset = Math.round((periodStart(new Date(event.created_at).getTime()) - cohort) / periodMs);
    if (offset < 0 || offset > maxOffset) continue;
    if (!entry.returns.has(offset)) entry.returns.set(offset, new Set());
    entry.returns.get(offset)?.add(visitor);
  }
  return {
    unit,
    identifiedVisitors,
    cohorts: [...cohorts.entries()].sort((a, b) => a[0] - b[0]).map(([cohort, entry]) => ({
      period: new Date(cohort).toISOString(),
      size: entry.size.size,
      values: Array.from({ length: maxOffset + 1 }, (_, offset) => {
        const visitors = entry.returns.get(offset)?.size || 0;
        return {
          offset, visitors,
          rate: entry.size.size ? Math.round((visitors / entry.size.size) * 1000) / 10 : 0,
        };
      }),
    })),
  };
}

function channelOf(event: RawEvent) {
  if (event.utm_medium && ["cpc", "ppc", "paid"].includes(event.utm_medium)) return "Paid search";
  if (event.utm_source) return "Campaign";
  const ref = (event.referrer_domain || "").toLowerCase();
  if (/google|bing|duckduckgo/.test(ref)) return "Organic search";
  if (/x\.com|twitter|facebook|instagram|linkedin/.test(ref)) return "Social";
  if (ref) return "Referral";
  return "Direct";
}

export async function attribution(website: WebsiteRef, params: URLSearchParams) {
  const range = parseRange(params);
  const modelParam = params.get("model") || "";
  const model = modelParam === "first" || modelParam === "first-click" ? "first" : "last";
  const typeParam = params.get("conversionType") || params.get("type") || "";
  const conversionType = typeParam === "page" || typeParam === "path" ? "page" : "event";
  const conversionValue = params.get("conversion") || params.get("step") || "purchase";
  const currency = params.get("currency") || "";
  const sessionIds = await filteredSessionIds(website, range, params);
  // Touches can predate the range; look back 90 days for the credited visit.
  const lookback = new Date(range.start.getTime() - 90 * 86400000);
  const events = await eventsForSessions(website.id, sessionIds, lookback, range.end, [1, 2]);
  const revenueRows = currency
    ? await prisma.revenue.findMany({
      where: { websiteId: website.id, currency, createdAt: { gte: range.start, lte: range.end } },
      select: { eventId: true, revenue: true },
    })
    : [];
  const revenueByEvent = new Map(revenueRows.map((r) => [r.eventId, r.revenue]));
  const bySession = new Map<string, RawEvent[]>();
  for (const event of events) {
    if (!bySession.has(event.session_id)) bySession.set(event.session_id, []);
    bySession.get(event.session_id)?.push(event);
  }
  type Credit = { conversions: number; sessions: Set<string>; revenue: number };
  const dimensions: Record<string, Map<string, Credit>> = {
    channel: new Map(), referrer: new Map(), paidAds: new Map(), utmSource: new Map(),
    utmMedium: new Map(), utmCampaign: new Map(), utmContent: new Map(), utmTerm: new Map(),
  };
  let totalConversions = 0;
  const convertingSessions = new Set<string>();
  for (const [sessionId, sessionEvents] of bySession) {
    const conversions = sessionEvents.filter((e) =>
      new Date(e.created_at) >= range.start
      && matchesStep(e, { type: conversionType, value: conversionValue }));
    if (!conversions.length) continue;
    convertingSessions.add(sessionId);
    for (const conversion of conversions) {
      totalConversions += 1;
      const at = new Date(conversion.created_at).getTime();
      // A touch is a landing with a referrer or campaign tags. Without one,
      // credit the entry page of the converting visit as direct.
      const touches = sessionEvents.filter((e) =>
        e.event_type === 1 && new Date(e.created_at).getTime() <= at
        && (e.referrer_domain || e.utm_source));
      const entry = sessionEvents.find((e) =>
        e.event_type === 1 && e.visit_id === conversion.visit_id);
      const touch = touches.length
        ? (model === "first" ? touches[0] : touches[touches.length - 1])
        : entry || conversion;
      const values: Record<string, string> = {
        channel: channelOf(touch),
        referrer: touch.referrer_domain || "Direct / none",
        utmSource: touch.utm_source || "(none)",
        utmMedium: touch.utm_medium || "(none)",
        utmCampaign: touch.utm_campaign || "(none)",
        utmContent: touch.utm_content || "(none)",
        utmTerm: touch.utm_term || "(none)",
      };
      if (channelOf(touch) === "Paid search") {
        values.paidAds = touch.utm_source || touch.referrer_domain || "(none)";
      }
      for (const [dimension, value] of Object.entries(values)) {
        const map = dimensions[dimension];
        if (!map.has(value)) map.set(value, { conversions: 0, sessions: new Set(), revenue: 0 });
        const credit = map.get(value) as Credit;
        credit.conversions += 1;
        credit.sessions.add(sessionId);
        credit.revenue += revenueByEvent.get(conversion.id) || 0;
      }
    }
  }
  const shape = (map: Map<string, Credit>) => [...map.entries()]
    .map(([x, credit]) => ({
      x, conversions: credit.conversions, visitors: credit.sessions.size,
      revenue: Math.round(credit.revenue * 100) / 100,
      share: totalConversions ? Math.round((credit.conversions / totalConversions) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.conversions - a.conversions);
  return {
    model, conversionType, conversion: conversionValue, currency: currency || null,
    totalConversions, convertingVisitors: convertingSessions.size,
    total: totalConversions,
    channel: shape(dimensions.channel), referrer: shape(dimensions.referrer),
    referrers: shape(dimensions.referrer), paidAds: shape(dimensions.paidAds),
    utmSource: shape(dimensions.utmSource), utmMedium: shape(dimensions.utmMedium),
    utmCampaign: shape(dimensions.utmCampaign), utmContent: shape(dimensions.utmContent),
    utmTerm: shape(dimensions.utmTerm),
    utmSources: shape(dimensions.utmSource), utmMediums: shape(dimensions.utmMedium),
    utmCampaigns: shape(dimensions.utmCampaign),
  };
}

export async function breakdown(website: WebsiteRef, params: URLSearchParams) {
  const range = parseRange(params);
  const fields = (params.get("fields") || "path,country")
    .split(",").map((f) => f.trim()).filter(Boolean).slice(0, 4);
  if (!fields.length) throw badRequest("Pick at least one field");
  for (const field of fields) {
    if (!ownColumn(METRIC_COLUMNS, field)) throw badRequest(`Unknown breakdown field: ${field}`);
  }
  const { where, values } = await buildWhere(website.id, range, params, website.resetAt);
  const selects = fields.map((f, i) => `COALESCE(${ownColumn(METRIC_COLUMNS, f)}, '') AS f${i}`).join(", ");
  const groups = fields.map((_, i) => `f${i}`).join(", ");
  const limit = Math.min(200, Math.max(1, Number(params.get("limit") || 50) || 50));
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT ${selects},
            COUNT(*) FILTER (WHERE e.event_type = 1)::bigint AS pageviews,
            COUNT(*) FILTER (WHERE e.event_type = 2)::bigint AS events,
            COUNT(DISTINCT e.session_id)::bigint AS visitors,
            COUNT(DISTINCT e.visit_id)::bigint AS visits
     FROM website_event e JOIN session s ON s.id = e.session_id
     WHERE ${where}
     GROUP BY ${groups} ORDER BY pageviews DESC, events DESC LIMIT ${limit}`,
    ...values,
  );
  return {
    fields,
    rows: rows.map((row) => ({
      values: fields.map((_, i) => String(row[`f${i}`] || "(none)")),
      pageviews: Number(row.pageviews), events: Number(row.events),
      visitors: Number(row.visitors), visits: Number(row.visits),
    })),
  };
}

const UTM_FIELDS: Record<string, string> = {
  utmSource: "e.utm_source", utmMedium: "e.utm_medium", utmCampaign: "e.utm_campaign",
  utmTerm: "e.utm_term", utmContent: "e.utm_content",
};

export async function utmMetrics(website: WebsiteRef, params: URLSearchParams) {
  const range = parseRange(params);
  const { where, values } = await buildWhere(website.id, range, params, website.resetAt);
  const type = params.get("type") || "";
  const run = async (column: string) => {
    const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
      `SELECT COALESCE(${column}, '') AS x, COUNT(*)::bigint AS y,
              COUNT(DISTINCT e.session_id)::bigint AS visitors,
              COUNT(DISTINCT e.visit_id)::bigint AS visits
       FROM website_event e JOIN session s ON s.id = e.session_id
       WHERE ${where} AND e.event_type = 1 AND ${column} IS NOT NULL AND ${column} <> ''
       GROUP BY x ORDER BY y DESC LIMIT 20`,
      ...values,
    );
    return rows.map((r) => ({
      x: String(r.x), y: Number(r.y), visitors: Number(r.visitors), visits: Number(r.visits),
    }));
  };
  if (type) {
    const column = ownColumn(UTM_FIELDS, type);
    if (!column) throw badRequest(`Unknown UTM field: ${type}`);
    return run(column);
  }
  return {
    utmSource: await run(UTM_FIELDS.utmSource),
    utmMedium: await run(UTM_FIELDS.utmMedium),
    utmCampaign: await run(UTM_FIELDS.utmCampaign),
    utmTerm: await run(UTM_FIELDS.utmTerm),
    utmContent: await run(UTM_FIELDS.utmContent),
  };
}

async function revenueTotals(
  website: WebsiteRef, range: Range, params: URLSearchParams, currency: string,
) {
  const { where, values } = await buildWhere(website.id, range, params, website.resetAt);
  const currencyPh = currency ? ` AND r.currency = $${values.length + 1}` : "";
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT COALESCE(SUM(r.revenue), 0)::float AS total,
            COUNT(*)::bigint AS transactions,
            COUNT(DISTINCT r.session_id)::bigint AS customers
     FROM revenue r
     JOIN website_event e ON e.id = r.event_id
     JOIN session s ON s.id = e.session_id
     WHERE ${where}${currencyPh}`,
    ...values, ...(currency ? [currency] : []),
  );
  const visitorRows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT COUNT(DISTINCT e.session_id)::bigint AS visitors
     FROM website_event e JOIN session s ON s.id = e.session_id WHERE ${where}`,
    ...values,
  );
  const total = Number(rows[0].total);
  const transactions = Number(rows[0].transactions);
  const visitors = Number(visitorRows[0].visitors);
  return {
    total: Math.round(total * 100) / 100,
    transactions,
    customers: Number(rows[0].customers),
    visitors,
    averageOrderValue: transactions ? Math.round((total / transactions) * 100) / 100 : 0,
    revenuePerVisitor: visitors ? Math.round((total / visitors) * 100) / 100 : 0,
  };
}

export async function revenueStats(website: WebsiteRef, params: URLSearchParams) {
  const range = parseRange(params);
  const currency = params.get("currency") || "USD";
  const current = await revenueTotals(website, range, params, currency);
  const span = range.end.getTime() - range.start.getTime();
  const prevRange = params.get("compare") === "yoy"
    ? { ...range, start: new Date(range.start.getTime() - 365 * 86400000), end: new Date(range.end.getTime() - 365 * 86400000) }
    : { ...range, start: new Date(range.start.getTime() - span), end: range.start };
  const previous = await revenueTotals(website, prevRange, params, currency);
  const currencies = await prisma.revenue.groupBy({
    by: ["currency"], where: { websiteId: website.id },
  });
  const shape = (key: keyof typeof current) => ({ value: current[key], prev: previous[key] });
  return {
    currency,
    currencies: currencies.map((c) => c.currency).sort(),
    total: shape("total"), transactions: shape("transactions"),
    customers: shape("customers"), visitors: shape("visitors"),
    averageOrderValue: shape("averageOrderValue"),
    revenuePerVisitor: shape("revenuePerVisitor"),
  };
}

export async function revenueChart(website: WebsiteRef, params: URLSearchParams) {
  const range = parseRange(params);
  const currency = params.get("currency") || "USD";
  const { where, values } = await buildWhere(website.id, range, params, website.resetAt);
  const tzIndex = values.length + 1;
  const currencyIndex = values.length + 2;
  const rows = await prisma.$queryRawUnsafe<{ bucket: Date; total: number; transactions: bigint }[]>(
    `SELECT date_trunc('${range.unit}', e.created_at AT TIME ZONE $${tzIndex}) AS bucket,
            COALESCE(SUM(r.revenue), 0)::float AS total,
            COUNT(*)::bigint AS transactions
     FROM revenue r
     JOIN website_event e ON e.id = r.event_id
     JOIN session s ON s.id = e.session_id
     WHERE ${where} AND r.currency = $${currencyIndex}
     GROUP BY bucket ORDER BY bucket`,
    ...values, range.timezone, currency,
  );
  let cumulative = 0;
  return bucketSeries(rows, range, (row, x) => {
    const total = row ? Math.round(Number(row.total) * 100) / 100 : 0;
    cumulative = Math.round((cumulative + total) * 100) / 100;
    return { x, total, transactions: row ? Number(row.transactions) : 0, cumulative };
  });
}

// Channel and referrer credit the entry page of the buying visit, since the
// purchase event itself carries no referrer or campaign tags.
const ENTRY_CHANNEL_CASE = `CASE
  WHEN entry.utm_medium IN ('cpc', 'ppc', 'paid') THEN 'Paid search'
  WHEN entry.utm_source IS NOT NULL THEN 'Campaign'
  WHEN entry.referrer_domain ILIKE '%google%' OR entry.referrer_domain ILIKE '%bing%' OR entry.referrer_domain ILIKE '%duckduckgo%' THEN 'Organic search'
  WHEN entry.referrer_domain ILIKE '%x.com%' OR entry.referrer_domain ILIKE '%twitter%' OR entry.referrer_domain ILIKE '%facebook%' OR entry.referrer_domain ILIKE '%instagram%' OR entry.referrer_domain ILIKE '%linkedin%' THEN 'Social'
  WHEN entry.referrer_domain IS NOT NULL THEN 'Referral'
  ELSE 'Direct' END`;

const REVENUE_DIMENSIONS: Record<string, string> = {
  path: "e.url_path", referrer: "entry.referrer_domain", currency: "r.currency",
  country: "s.country", region: "s.region", channel: ENTRY_CHANNEL_CASE,
  event: "r.event_name",
};

export async function revenueMetrics(website: WebsiteRef, params: URLSearchParams) {
  const range = parseRange(params);
  const type = params.get("type") || "path";
  const column = ownColumn(REVENUE_DIMENSIONS, type);
  if (!column) throw badRequest(`Unknown revenue breakdown: ${type}`);
  const currency = params.get("currency") || "USD";
  const { where, values } = await buildWhere(website.id, range, params, website.resetAt);
  const currencyClause = type === "currency" ? "" : ` AND r.currency = $${values.length + 1}`;
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT COALESCE(${column}, '') AS x,
            COALESCE(SUM(r.revenue), 0)::float AS total,
            COUNT(*)::bigint AS transactions,
            COUNT(DISTINCT r.session_id)::bigint AS customers
     FROM revenue r
     JOIN website_event e ON e.id = r.event_id
     JOIN session s ON s.id = e.session_id
     LEFT JOIN LATERAL (
       SELECT referrer_domain, utm_source, utm_medium FROM website_event entry_event
       WHERE entry_event.visit_id = e.visit_id AND entry_event.event_type = 1
       ORDER BY entry_event.created_at LIMIT 1
     ) entry ON true
     WHERE ${where}${currencyClause}
     GROUP BY x ORDER BY total DESC LIMIT 20`,
    ...values, ...(type === "currency" ? [] : [currency]),
  );
  return rows.map((r) => ({
    x: String(r.x || "(none)"),
    total: Math.round(Number(r.total) * 100) / 100,
    transactions: Number(r.transactions), customers: Number(r.customers),
  }));
}

export async function revenueSessions(website: WebsiteRef, params: URLSearchParams) {
  const range = parseRange(params);
  const currency = params.get("currency") || "USD";
  const { page, pageSize, offset } = parsePaging(params, 20);
  const { where, values } = await buildWhere(website.id, range, params, website.resetAt);
  const currencyIndex = values.length + 1;
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT r.session_id, s.country, s.browser, s.device, s.distinct_id,
            COALESCE(SUM(r.revenue), 0)::float AS total,
            COUNT(*)::bigint AS transactions,
            MAX(r.created_at) AS last_at,
            COUNT(*) OVER ()::bigint AS full_count
     FROM revenue r
     JOIN website_event e ON e.id = r.event_id
     JOIN session s ON s.id = e.session_id
     WHERE ${where} AND r.currency = $${currencyIndex}
     GROUP BY r.session_id, s.country, s.browser, s.device, s.distinct_id
     ORDER BY total DESC LIMIT ${pageSize} OFFSET ${offset}`,
    ...values, currency,
  );
  return {
    data: rows.map((r) => ({
      sessionId: String(r.session_id),
      country: r.country ? String(r.country) : null,
      browser: r.browser ? String(r.browser) : null,
      device: r.device ? String(r.device) : null,
      distinctId: r.distinct_id ? String(r.distinct_id) : null,
      total: Math.round(Number(r.total) * 100) / 100,
      transactions: Number(r.transactions),
      lastAt: new Date(r.last_at as Date).toISOString(),
    })),
    count: rows.length ? Number(rows[0].full_count) : 0,
    page, pageSize,
  };
}

export const VITALS = ["lcp", "inp", "cls", "fcp", "ttfb"] as const;
export type Vital = typeof VITALS[number];

// Thresholds for a good / needs work / poor reading, per vital.
export const VITAL_THRESHOLDS: Record<Vital, [number, number]> = {
  lcp: [2500, 4000], inp: [200, 500], cls: [0.1, 0.25], fcp: [1800, 3000], ttfb: [800, 1800],
};

function vitalRating(vital: Vital, p75: number) {
  const [good, poor] = VITAL_THRESHOLDS[vital];
  if (!p75) return "no-data";
  return p75 <= good ? "good" : p75 <= poor ? "needs-work" : "poor";
}

export async function performanceStats(website: WebsiteRef, params: URLSearchParams) {
  const range = parseRange(params);
  const { where, values } = await buildWhere(website.id, range, params, website.resetAt);
  const selects = VITALS.map((v) => `
    COUNT(e.${v})::bigint AS ${v}_samples,
    COALESCE(percentile_cont(0.5) WITHIN GROUP (ORDER BY e.${v}), 0)::float AS ${v}_p50,
    COALESCE(percentile_cont(0.75) WITHIN GROUP (ORDER BY e.${v}), 0)::float AS ${v}_p75,
    COALESCE(percentile_cont(0.95) WITHIN GROUP (ORDER BY e.${v}), 0)::float AS ${v}_p95,
    COALESCE(AVG(e.${v}), 0)::float AS ${v}_avg`).join(",");
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT ${selects}
     FROM website_event e JOIN session s ON s.id = e.session_id
     WHERE ${where} AND e.event_type = 5`,
    ...values,
  );
  const row = rows[0] || {};
  const round = (vital: Vital, value: number) =>
    vital === "cls" ? Math.round(value * 1000) / 1000 : Math.round(value);
  return {
    vitals: VITALS.map((vital) => {
      const p75 = round(vital, Number(row[`${vital}_p75`] || 0));
      return {
        metric: vital,
        samples: Number(row[`${vital}_samples`] || 0),
        p50: round(vital, Number(row[`${vital}_p50`] || 0)),
        p75,
        p95: round(vital, Number(row[`${vital}_p95`] || 0)),
        average: round(vital, Number(row[`${vital}_avg`] || 0)),
        rating: vitalRating(vital, p75),
      };
    }),
  };
}

export async function performanceChart(website: WebsiteRef, params: URLSearchParams) {
  const range = parseRange(params);
  const metric = (params.get("metric") || "lcp") as Vital;
  if (!VITALS.includes(metric)) throw badRequest(`Unknown performance metric: ${metric}`);
  const { where, values } = await buildWhere(website.id, range, params, website.resetAt);
  const tzIndex = values.length + 1;
  const rows = await prisma.$queryRawUnsafe<{ bucket: Date; p75: number; samples: bigint }[]>(
    `SELECT date_trunc('${range.unit}', e.created_at AT TIME ZONE $${tzIndex}) AS bucket,
            COALESCE(percentile_cont(0.75) WITHIN GROUP (ORDER BY e.${metric}), 0)::float AS p75,
            COUNT(e.${metric})::bigint AS samples
     FROM website_event e JOIN session s ON s.id = e.session_id
     WHERE ${where} AND e.event_type = 5
     GROUP BY bucket ORDER BY bucket`,
    ...values, range.timezone,
  );
  return bucketSeries(rows, range, (row, x) => ({
    x,
    value: row ? (metric === "cls" ? Math.round(Number(row.p75) * 1000) / 1000 : Math.round(Number(row.p75))) : 0,
    samples: row ? Number(row.samples) : 0,
  }));
}

const PERFORMANCE_DIMENSIONS: Record<string, string> = {
  path: "e.url_path", browser: "s.browser", device: "s.device", os: "s.os", country: "s.country",
};

export async function performanceMetrics(website: WebsiteRef, params: URLSearchParams) {
  const range = parseRange(params);
  const type = params.get("type") || "path";
  const column = ownColumn(PERFORMANCE_DIMENSIONS, type);
  if (!column) throw badRequest(`Unknown performance breakdown: ${type}`);
  const { where, values } = await buildWhere(website.id, range, params, website.resetAt);
  const selects = VITALS.map((v) =>
    `COALESCE(percentile_cont(0.75) WITHIN GROUP (ORDER BY e.${v}), 0)::float AS ${v}_p75`).join(", ");
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT COALESCE(${column}, '') AS x, COUNT(*)::bigint AS samples, ${selects}
     FROM website_event e JOIN session s ON s.id = e.session_id
     WHERE ${where} AND e.event_type = 5
     GROUP BY x ORDER BY samples DESC LIMIT 20`,
    ...values,
  );
  return rows.map((row) => {
    const out: Record<string, unknown> = {
      x: String(row.x || "(none)"), samples: Number(row.samples),
    };
    for (const vital of VITALS) {
      const value = Number(row[`${vital}_p75`] || 0);
      out[vital] = vital === "cls" ? Math.round(value * 1000) / 1000 : Math.round(value);
    }
    return out;
  });
}

const annotationSchema = z.object({
  date: z.string().min(1).max(40),
  allDay: z.boolean().default(true),
  note: z.string().trim().min(1).max(500),
});

function shapeAnnotation(row: {
  id: string; websiteId: string; date: Date; allDay: boolean; note: string;
  createdAt: Date; updatedAt: Date;
}) {
  return {
    id: row.id, websiteId: row.websiteId, date: row.date.toISOString(),
    allDay: row.allDay, note: row.note,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listAnnotations(websiteId: string, params: URLSearchParams) {
  const where: { websiteId: string; date?: { gte?: Date; lte?: Date } } = { websiteId };
  if (params.get("startAt") || params.get("endAt") || params.get("period")
    || params.get("startDate") || params.get("endDate")) {
    const range = parseRange(params);
    where.date = { gte: range.start, lte: range.end };
  }
  const rows = await prisma.annotation.findMany({ where, orderBy: { date: "asc" }, take: 1000 });
  return rows.map(shapeAnnotation);
}

function parseAnnotationBody(body: Record<string, unknown>) {
  const parsed = annotationSchema.safeParse(body);
  if (!parsed.success) throw badRequest("An annotation needs a date and a note of up to 500 characters");
  const date = new Date(parsed.data.date);
  if (Number.isNaN(date.getTime())) throw badRequest("Invalid annotation date");
  return { date, allDay: parsed.data.allDay, note: parsed.data.note };
}

export async function createAnnotation(
  websiteId: string, userId: string, body: Record<string, unknown>,
) {
  const data = parseAnnotationBody(body);
  const row = await prisma.annotation.create({ data: { websiteId, userId, ...data } });
  return shapeAnnotation(row);
}

async function getAnnotationRow(websiteId: string, id: string) {
  const row = await prisma.annotation.findFirst({ where: { id, websiteId } });
  if (!row) throw notFound("Annotation not found");
  return row;
}

export async function getAnnotation(websiteId: string, id: string) {
  return shapeAnnotation(await getAnnotationRow(websiteId, id));
}

export async function updateAnnotation(
  websiteId: string, id: string, body: Record<string, unknown>,
) {
  await getAnnotationRow(websiteId, id);
  const data = parseAnnotationBody(body);
  const row = await prisma.annotation.update({ where: { id }, data });
  return shapeAnnotation(row);
}

export async function deleteAnnotation(websiteId: string, id: string) {
  await getAnnotationRow(websiteId, id);
  await prisma.annotation.delete({ where: { id } });
  return { ok: true };
}
