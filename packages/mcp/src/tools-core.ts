import { z } from "zod";
import { McpToolError } from "./errors.js";
import {
  asArray,
  asRecord,
  clampLimit,
  compareSchema,
  DATA_TYPE_CODES,
  DATA_TYPE_NAMES,
  dateStringSchema,
  filtersSchema,
  forwardFilters,
  iso,
  limitSchema,
  num,
  pageFields,
  pageSchema,
  pagedRows,
  pageSizeSchema,
  pageviewFiltersSchema,
  paging,
  parseRange,
  round,
  sessionShape,
  str,
  timezoneSchema,
  unitSchema,
  websiteIdSchema,
  type AnyToolDefinition,
  type ToolDefinition,
} from "./shared.js";

function statsSide(source: Record<string, unknown>, key: "value" | "prev") {
  const pick = (field: string) => {
    const entry = asRecord(source[field]);
    return num(entry[key] ?? (key === "value" ? source[field] : 0));
  };
  const pageviews = pick("pageviews");
  const visitors = pick("visitors");
  const visits = pick("visits");
  const bounces = Math.min(pick("bounces"), visits);
  const totalTime = pick("totaltime") || pick("totalTime");
  return {
    pageviews,
    visitors,
    visits,
    bounces,
    bounceRate: visits ? round((bounces / visits) * 100, 1) : 0,
    averageVisitDurationSeconds: visits ? round(totalTime / visits, 1) : 0,
    viewsPerVisit: visits ? round(pageviews / visits, 2) : 0,
  };
}

const listWebsites: ToolDefinition<
  z.ZodObject<{
    search: z.ZodOptional<z.ZodString>;
    page: typeof pageSchema;
    pageSize: typeof pageSizeSchema;
  }>
> = {
  name: "list_websites",
  title: "List websites",
  description:
    "List the websites this credential can view, including sites shared through a team. Call this first to find the website ID the other tools need.",
  inputSchema: z.object({
    search: z.string().optional().describe("Only return sites whose name or domain contains this text."),
    page: pageSchema,
    pageSize: pageSizeSchema,
  }),
  async handler(input, { client }) {
    const { page, pageSize } = paging(input);
    const result = await client.listWebsites({
      includeTeams: true,
      ...(input.search ? { search: input.search } : {}),
      page,
      pageSize,
    });
    const { rows, count } = pagedRows(result, page, pageSize);
    return {
      websites: rows.map((row) => {
        const record = asRecord(row);
        return {
          id: str(record.id),
          name: str(record.name),
          domain: str(record.domain),
          teamId: str(record.teamId),
          createdAt: iso(record.createdAt),
        };
      }),
      ...pageFields(page, pageSize, count),
    };
  },
};

const getWebsiteDaterange: ToolDefinition<
  z.ZodObject<{ websiteId: typeof websiteIdSchema }>
> = {
  name: "get_website_daterange",
  title: "Website data date range",
  description:
    "The earliest and latest data recorded for a website. Check this when a range returns nothing, so you can tell an empty range from a site with no data.",
  inputSchema: z.object({ websiteId: websiteIdSchema }),
  async handler(input, { client }) {
    const result = asRecord(
      await client.getWebsiteDateRange({ websiteId: input.websiteId }),
    );
    const startAt = iso(result.startAt ?? result.startDate);
    const endAt = iso(result.endAt ?? result.endDate);
    return {
      websiteId: input.websiteId,
      startAt,
      endAt,
      hasData: Boolean(startAt && endAt),
    };
  },
};

const rangeFields = {
  websiteId: websiteIdSchema,
  startAt: dateStringSchema,
  endAt: dateStringSchema.optional().describe("ISO 8601 date or timestamp. Defaults to now."),
};

const getWebsiteStats: ToolDefinition<
  z.ZodObject<{
    websiteId: typeof websiteIdSchema;
    startAt: typeof dateStringSchema;
    endAt: z.ZodOptional<typeof dateStringSchema>;
    timezone: typeof timezoneSchema;
    compare: typeof compareSchema;
    filters: typeof pageviewFiltersSchema;
  }>
> = {
  name: "get_website_stats",
  title: "Website headline stats",
  description:
    "Headline totals for a website over a date range: pageviews, visitors, visits, bounces, bounce rate, average visit duration and views per visit, with the same figures for the comparison period.",
  inputSchema: z.object({
    ...rangeFields,
    timezone: timezoneSchema,
    compare: compareSchema,
    filters: pageviewFiltersSchema,
  }),
  async handler(input, { client }) {
    const range = parseRange(input.startAt, input.endAt);
    const compare = input.compare ?? "prev";
    const result = await client.getWebsiteStats({
      websiteId: input.websiteId,
      startAt: range.startAt,
      endAt: range.endAt,
      compare,
      ...(input.timezone ? { timezone: input.timezone } : {}),
      ...forwardFilters(input.filters),
    });
    // The API answers either one object with value/prev pairs or a
    // two-entry array of current and comparison totals.
    let current: Record<string, unknown>;
    let previous: Record<string, unknown>;
    if (Array.isArray(result)) {
      current = statsSide(asRecord(result[0]), "value");
      previous = statsSide(asRecord(result[1]), "value");
    } else {
      const record = asRecord(result);
      current = statsSide(record, "value");
      previous = statsSide(record, "prev");
    }
    return { range: range.range, compare, current, previous };
  },
};

function seriesPoints(rows: unknown[], field: string) {
  return rows.map((row) => {
    const record = asRecord(row);
    return {
      date: iso(record.x ?? record.date ?? record.t) ?? str(record.x ?? record.date),
      value: num(record[field] ?? record.y ?? record.value),
    };
  });
}

const getWebsiteTraffic: ToolDefinition<
  z.ZodObject<{
    websiteId: typeof websiteIdSchema;
    startAt: typeof dateStringSchema;
    endAt: z.ZodOptional<typeof dateStringSchema>;
    unit: typeof unitSchema;
    timezone: typeof timezoneSchema;
    compare: typeof compareSchema;
    filters: typeof pageviewFiltersSchema;
  }>
> = {
  name: "get_website_traffic",
  title: "Website traffic over time",
  description:
    "Pageviews and visits over time for a website, bucketed by minute, hour, day, month or year. Use this for trends; use get_website_stats for totals.",
  inputSchema: z.object({
    ...rangeFields,
    unit: unitSchema,
    timezone: timezoneSchema,
    compare: compareSchema,
    filters: pageviewFiltersSchema,
  }),
  async handler(input, { client }) {
    const range = parseRange(input.startAt, input.endAt);
    const compare = input.compare ?? "prev";
    const result = await client.getWebsitePageviews({
      websiteId: input.websiteId,
      startAt: range.startAt,
      endAt: range.endAt,
      compare,
      ...(input.unit ? { unit: input.unit } : {}),
      ...(input.timezone ? { timezone: input.timezone } : {}),
      ...forwardFilters(input.filters),
    });
    const record = asRecord(result);
    const currentRows = Array.isArray(result)
      ? result
      : asArray(record.pageviews ?? record.current ?? record.data);
    const out: Record<string, unknown> = {
      range: range.range,
      compare,
      unit: input.unit ?? "auto",
      pageviews: seriesPoints(currentRows, "pageviews"),
      visits: seriesPoints(currentRows, "visits").map((point, index) => ({
        date: point.date,
        value: point.value || num(asRecord(currentRows[index]).visitors),
      })),
    };
    const previous = asRecord(record.previous);
    const previousRows = asArray(previous.pageviews ?? previous.data);
    if (previousRows.length) {
      out.previous = {
        range: previous.range ?? null,
        pageviews: seriesPoints(previousRows, "pageviews"),
        visits: seriesPoints(previousRows, "visits"),
      };
    }
    return out;
  },
};

const METRIC_TYPES = [
  "path", "entry", "exit", "title", "query", "hostname", "referrer", "domain",
  "channel", "event", "tag", "browser", "os", "device", "screen", "language",
  "country", "region", "city", "distinctId", "utmSource", "utmMedium",
  "utmCampaign", "utmContent", "utmTerm",
] as const;

const VISITOR_DIMENSIONS = new Set([
  "browser", "os", "device", "screen", "language", "country", "region",
  "city", "distinctId", "referrer", "domain", "channel", "utmSource",
  "utmMedium", "utmCampaign", "utmContent", "utmTerm",
]);

const getWebsiteMetrics: ToolDefinition<
  z.ZodObject<{
    websiteId: typeof websiteIdSchema;
    startAt: typeof dateStringSchema;
    endAt: z.ZodOptional<typeof dateStringSchema>;
    type: z.ZodType<(typeof METRIC_TYPES)[number]>;
    limit: typeof limitSchema;
    offset: z.ZodOptional<z.ZodNumber>;
    search: z.ZodOptional<z.ZodString>;
    timezone: typeof timezoneSchema;
    filters: typeof filtersSchema;
  }>
> = {
  name: "get_website_metrics",
  title: "Website metric breakdown",
  description:
    "Ranked breakdown of traffic by one dimension, such as path, referrer, country or browser. The measure field says whether values count visitors or views.",
  inputSchema: z.object({
    ...rangeFields,
    type: z.enum(METRIC_TYPES).describe("The dimension to break traffic down by."),
    limit: limitSchema,
    offset: z.number().int().nonnegative().optional().describe("Rows to skip before the ranked list starts."),
    search: z.string().optional().describe("Only return values containing this text."),
    timezone: timezoneSchema,
    filters: filtersSchema,
  }),
  async handler(input, { client }) {
    if (input.filters?.event && input.type !== "event") {
      throw new McpToolError(
        "invalid_input",
        "filters.event only works when type is event. Remove the event filter or change the type.",
      );
    }
    const range = parseRange(input.startAt, input.endAt);
    const limit = clampLimit(input.limit);
    const result = await client.getWebsiteMetrics({
      websiteId: input.websiteId,
      startAt: range.startAt,
      endAt: range.endAt,
      type: input.type,
      limit,
      ...(input.offset !== undefined ? { offset: input.offset } : {}),
      ...(input.search ? { search: input.search } : {}),
      ...(input.timezone ? { timezone: input.timezone } : {}),
      ...forwardFilters(input.filters),
    });
    return {
      range: range.range,
      type: input.type,
      measure: VISITOR_DIMENSIONS.has(input.type) ? "visitors" : "views",
      metrics: asArray(result).map((row) => {
        const record = asRecord(row);
        const name = record.x ?? record.name;
        return {
          name: name === null || name === undefined || name === "" ? "(none)" : String(name),
          value: num(record.y ?? record.value),
        };
      }),
    };
  },
};

const getRealtime: ToolDefinition<
  z.ZodObject<{ websiteId: typeof websiteIdSchema }>
> = {
  name: "get_realtime",
  title: "Visitors right now",
  description: "How many visitors are active on the website right now, in the last few minutes.",
  inputSchema: z.object({ websiteId: websiteIdSchema }),
  annotations: { idempotentHint: false },
  async handler(input, { client }) {
    const result = asRecord(
      await client.getWebsiteActive({ websiteId: input.websiteId }),
    );
    return {
      websiteId: input.websiteId,
      activeVisitors: num(result.visitors ?? result.activeVisitors ?? result.value),
      asOf: new Date().toISOString(),
    };
  },
};

const getEvents: ToolDefinition<
  z.ZodObject<{
    websiteId: typeof websiteIdSchema;
    startAt: typeof dateStringSchema;
    endAt: z.ZodOptional<typeof dateStringSchema>;
    event: z.ZodOptional<z.ZodString>;
    search: z.ZodOptional<z.ZodString>;
    page: typeof pageSchema;
    pageSize: typeof pageSizeSchema;
    filters: typeof filtersSchema;
  }>
> = {
  name: "get_events",
  title: "Individual events",
  description:
    "Individual tracked events for a website, newest first, page by page. Page rather than asking for one huge page.",
  inputSchema: z.object({
    ...rangeFields,
    event: z.string().optional().describe("Only return events with this name. Overrides filters.event."),
    search: z.string().optional().describe("Only return events matching this text."),
    page: pageSchema,
    pageSize: pageSizeSchema,
    filters: filtersSchema,
  }),
  async handler(input, { client }) {
    const range = parseRange(input.startAt, input.endAt);
    const { page, pageSize } = paging(input);
    const filters = forwardFilters(input.filters);
    if (input.event) filters.event = input.event;
    const result = await client.getWebsiteEvents({
      websiteId: input.websiteId,
      startAt: range.startAt,
      endAt: range.endAt,
      page,
      pageSize,
      ...(input.search ? { search: input.search } : {}),
      ...filters,
    });
    const { rows, count } = pagedRows(result, page, pageSize);
    return {
      range: range.range,
      events: rows.map((row) => {
        const record = asRecord(row);
        const type = record.eventType ?? record.type;
        return {
          id: str(record.id),
          sessionId: str(record.sessionId),
          createdAt: iso(record.createdAt),
          type: type === 1 ? "pageview" : type === 2 ? "event" : (type ?? null),
          name: str(record.eventName ?? record.name),
          path: str(record.urlPath ?? record.path),
          title: str(record.pageTitle ?? record.title),
          hostname: str(record.hostname),
          referrer: str(record.referrerDomain ?? record.referrer),
          browser: str(record.browser),
          os: str(record.os),
          device: str(record.device),
          country: str(record.country),
          distinctId: str(record.distinctId),
        };
      }),
      ...pageFields(page, pageSize, count),
    };
  },
};

function eventStatsSide(source: Record<string, unknown>, key: "value" | "prev") {
  const pick = (field: string) => {
    const entry = asRecord(source[field]);
    return num(entry[key] ?? (key === "value" ? source[field] : 0));
  };
  return {
    events: pick("events"),
    visitors: pick("visitors"),
    visits: pick("visits"),
    uniqueEvents: pick("uniqueEvents"),
  };
}

const getEventStats: ToolDefinition<
  z.ZodObject<{
    websiteId: typeof websiteIdSchema;
    startAt: typeof dateStringSchema;
    endAt: z.ZodOptional<typeof dateStringSchema>;
    compare: typeof compareSchema;
    filters: typeof filtersSchema;
  }>
> = {
  name: "get_event_stats",
  title: "Custom event totals",
  description:
    "Custom event totals for a date range and the comparison period: events, visitors, visits and distinct event names.",
  inputSchema: z.object({
    ...rangeFields,
    compare: compareSchema,
    filters: filtersSchema,
  }),
  async handler(input, { client }) {
    const range = parseRange(input.startAt, input.endAt);
    const compare = input.compare ?? "prev";
    const result = asRecord(
      await client.getWebsiteEventStats({
        websiteId: input.websiteId,
        startAt: range.startAt,
        endAt: range.endAt,
        compare,
        ...forwardFilters(input.filters),
      }),
    );
    return {
      range: range.range,
      compare,
      current: eventStatsSide(result, "value"),
      previous: eventStatsSide(result, "prev"),
    };
  },
};

const getEventSeries: ToolDefinition<
  z.ZodObject<{
    websiteId: typeof websiteIdSchema;
    startAt: typeof dateStringSchema;
    endAt: z.ZodOptional<typeof dateStringSchema>;
    unit: typeof unitSchema;
    timezone: typeof timezoneSchema;
    limit: typeof limitSchema;
    filters: typeof filtersSchema;
  }>
> = {
  name: "get_event_series",
  title: "Events over time by name",
  description:
    "Custom event counts over time, grouped by event name, for the most frequent names in the range.",
  inputSchema: z.object({
    ...rangeFields,
    unit: unitSchema,
    timezone: timezoneSchema,
    limit: limitSchema,
    filters: filtersSchema,
  }),
  async handler(input, { client }) {
    const range = parseRange(input.startAt, input.endAt);
    const limit = clampLimit(input.limit);
    const result = await client.getWebsiteEventSeries({
      websiteId: input.websiteId,
      startAt: range.startAt,
      endAt: range.endAt,
      unit: input.unit ?? "day",
      timezone: input.timezone ?? "UTC",
      limit,
      ...forwardFilters(input.filters),
    });
    const rows = asArray(result);
    const grouped = new Map<string, Array<{ date: string | null; value: number }>>();
    for (const row of rows) {
      const record = asRecord(row);
      const name = str(record.name ?? record.eventName) ?? "(all events)";
      const point = {
        date: iso(record.x ?? record.date) ?? str(record.x ?? record.date),
        value: num(record.events ?? record.y ?? record.value),
      };
      const series = grouped.get(name) ?? [];
      series.push(point);
      grouped.set(name, series);
    }
    const events = [...grouped.entries()]
      .map(([name, series]) => ({
        name,
        total: series.reduce((sum, point) => sum + point.value, 0),
        series,
      }))
      .sort((a, b) => b.total - a.total)
      .slice(0, limit);
    return { range: range.range, unit: input.unit ?? "day", events };
  },
};

const getEventProperties: ToolDefinition<
  z.ZodObject<{
    websiteId: typeof websiteIdSchema;
    startAt: typeof dateStringSchema;
    endAt: z.ZodOptional<typeof dateStringSchema>;
    propertyName: z.ZodOptional<z.ZodString>;
    eventName: z.ZodOptional<z.ZodString>;
    dataType: z.ZodOptional<z.ZodType<"string" | "number" | "boolean" | "date" | "array">>;
    filters: typeof filtersSchema;
  }>
> = {
  name: "get_event_properties",
  title: "Event properties",
  description:
    "Without propertyName, lists the custom properties recorded with events and how often each appears. With propertyName, lists that property's values ranked by frequency.",
  inputSchema: z.object({
    ...rangeFields,
    propertyName: z.string().optional().describe("Show values for this property instead of the property list."),
    eventName: z.string().optional().describe("Only look at events with this name."),
    dataType: z
      .enum(["string", "number", "boolean", "date", "array"])
      .optional()
      .describe("Only properties or values of this type."),
    filters: filtersSchema,
  }),
  async handler(input, { client }) {
    const range = parseRange(input.startAt, input.endAt);
    const filters = forwardFilters(input.filters);
    if (input.propertyName) {
      const result = await client.getEventDataValues({
        websiteId: input.websiteId,
        startAt: range.startAt,
        endAt: range.endAt,
        propertyName: input.propertyName,
        key: input.propertyName,
        ...(input.eventName ? { eventName: input.eventName } : {}),
        ...(input.dataType ? { dataType: DATA_TYPE_CODES[input.dataType] } : {}),
        ...filters,
      });
      return {
        range: range.range,
        propertyName: input.propertyName,
        values: asArray(result).map((row) => {
          const record = asRecord(row);
          return { value: record.value ?? null, count: num(record.count) };
        }),
      };
    }
    const [properties, stats] = await Promise.all([
      client.getEventDataProperties({
        websiteId: input.websiteId,
        startAt: range.startAt,
        endAt: range.endAt,
        ...(input.eventName ? { eventName: input.eventName } : {}),
        ...filters,
      }),
      client.getEventDataStats({
        websiteId: input.websiteId,
        startAt: range.startAt,
        endAt: range.endAt,
        ...filters,
      }),
    ]);
    const rows = asArray(properties)
      .map((row) => {
        const record = asRecord(row);
        const code = num(record.dataType);
        return {
          eventName: str(record.eventName),
          propertyName: str(record.propertyName ?? record.key),
          dataType: DATA_TYPE_NAMES[code] ?? str(record.dataType) ?? "string",
          count: num(record.count),
        };
      })
      .filter((row) => !input.dataType || row.dataType === input.dataType);
    const totals = asRecord(stats);
    return {
      range: range.range,
      properties: rows,
      totals: {
        events: num(totals.events),
        properties: num(totals.keys ?? totals.properties) || rows.length,
        records: num(totals.properties ?? totals.records),
      },
    };
  },
};

const getSessions: ToolDefinition<
  z.ZodObject<{
    websiteId: typeof websiteIdSchema;
    startAt: typeof dateStringSchema;
    endAt: z.ZodOptional<typeof dateStringSchema>;
    search: z.ZodOptional<z.ZodString>;
    page: typeof pageSchema;
    pageSize: typeof pageSizeSchema;
    filters: typeof filtersSchema;
  }>
> = {
  name: "get_sessions",
  title: "Visitor sessions",
  description: "Visitor sessions for a website, newest first, page by page.",
  inputSchema: z.object({
    ...rangeFields,
    search: z.string().optional().describe("Only return sessions matching this text."),
    page: pageSchema,
    pageSize: pageSizeSchema,
    filters: filtersSchema,
  }),
  async handler(input, { client }) {
    const range = parseRange(input.startAt, input.endAt);
    const { page, pageSize } = paging(input);
    const result = await client.getWebsiteSessions({
      websiteId: input.websiteId,
      startAt: range.startAt,
      endAt: range.endAt,
      page,
      pageSize,
      ...(input.search ? { search: input.search } : {}),
      ...forwardFilters(input.filters),
    });
    const { rows, count } = pagedRows(result, page, pageSize);
    return {
      range: range.range,
      sessions: rows.map(sessionShape),
      ...pageFields(page, pageSize, count),
    };
  },
};

const getSessionStats: ToolDefinition<
  z.ZodObject<{
    websiteId: typeof websiteIdSchema;
    startAt: typeof dateStringSchema;
    endAt: z.ZodOptional<typeof dateStringSchema>;
    filters: typeof filtersSchema;
  }>
> = {
  name: "get_session_stats",
  title: "Session totals",
  description: "Session-level totals for a date range: visitors, visits, pageviews, events and countries.",
  inputSchema: z.object({
    ...rangeFields,
    filters: filtersSchema,
  }),
  async handler(input, { client }) {
    const range = parseRange(input.startAt, input.endAt);
    const result = asRecord(
      await client.getWebsiteSessionStats({
        websiteId: input.websiteId,
        startAt: range.startAt,
        endAt: range.endAt,
        ...forwardFilters(input.filters),
      }),
    );
    return {
      range: range.range,
      visitors: num(result.visitors),
      visits: num(result.visits),
      pageviews: num(result.pageviews ?? result.views),
      events: num(result.events),
      countries: num(result.countries),
    };
  },
};

const getSession: ToolDefinition<
  z.ZodObject<{
    websiteId: typeof websiteIdSchema;
    sessionId: z.ZodType<string>;
    includeActivity: z.ZodOptional<z.ZodBoolean>;
  }>
> = {
  name: "get_session",
  title: "One visitor session",
  description:
    "One visitor session with its custom properties and an activity timeline of the pages and events in it.",
  inputSchema: z.object({
    websiteId: websiteIdSchema,
    sessionId: z.uuid().describe("The session ID, from get_sessions or get_events."),
    includeActivity: z
      .boolean()
      .optional()
      .describe("Include the activity timeline. Defaults to true."),
  }),
  async handler(input, { client }) {
    const [session, properties] = await Promise.all([
      client.getWebsiteSession({
        websiteId: input.websiteId,
        sessionId: input.sessionId,
      }),
      client.getWebsiteSessionProperties({
        websiteId: input.websiteId,
        sessionId: input.sessionId,
      }),
    ]);
    const shape = sessionShape(session);
    const propertyObject: Record<string, unknown> = {};
    if (Array.isArray(properties)) {
      for (const row of properties) {
        const record = asRecord(row);
        const key = str(record.key ?? record.name);
        if (key) propertyObject[key] = record.value ?? null;
      }
    } else {
      Object.assign(propertyObject, asRecord(properties));
    }
    const out: Record<string, unknown> = {
      session: shape,
      properties: propertyObject,
    };
    if (input.includeActivity !== false) {
      const first = shape.firstAt ? Date.parse(String(shape.firstAt)) : NaN;
      const last = shape.lastAt ? Date.parse(String(shape.lastAt)) : NaN;
      const hour = 60 * 60 * 1000;
      const startAt = Number.isNaN(first) ? Date.now() - 30 * 24 * hour : first - hour;
      const endAt = Number.isNaN(last) ? Date.now() : last + hour;
      const activity = await client.getWebsiteSessionActivity({
        websiteId: input.websiteId,
        sessionId: input.sessionId,
        startAt,
        endAt,
      });
      const rows = asArray(activity);
      out.activity = rows.slice(0, 200).map((row) => {
        const record = asRecord(row);
        const type = record.eventType ?? record.type;
        return {
          at: iso(record.createdAt ?? record.at),
          type: type === 2 || type === "event" ? "event" : "pageview",
          name: str(record.eventName ?? record.name),
          path: str(record.urlPath ?? record.path),
          query: str(record.urlQuery ?? record.query),
          referrer: str(record.referrerDomain ?? record.referrer),
          visitId: str(record.visitId),
          eventId: str(record.id ?? record.eventId),
        };
      });
      out.activityTruncated = rows.length > 200;
    }
    return out;
  },
};

const getAnnotations: ToolDefinition<
  z.ZodObject<{
    websiteId: typeof websiteIdSchema;
    startAt: z.ZodOptional<typeof dateStringSchema>;
    endAt: z.ZodOptional<typeof dateStringSchema>;
    search: z.ZodOptional<z.ZodString>;
    page: typeof pageSchema;
    pageSize: typeof pageSizeSchema;
  }>
> = {
  name: "get_annotations",
  title: "Annotations",
  description:
    "Dated notes recorded against the website, such as launches or campaigns. Give startAt to limit them to a date range.",
  inputSchema: z.object({
    websiteId: websiteIdSchema,
    startAt: dateStringSchema.optional(),
    endAt: dateStringSchema.optional().describe("ISO 8601 date or timestamp. Defaults to now when startAt is given."),
    search: z.string().optional().describe("Only return notes containing this text."),
    page: pageSchema,
    pageSize: pageSizeSchema,
  }),
  async handler(input, { client }) {
    const { page, pageSize } = paging(input);
    const range = input.startAt ? parseRange(input.startAt, input.endAt) : null;
    const result = await client.getWebsiteAnnotations({
      websiteId: input.websiteId,
      page,
      pageSize,
      ...(range ? { startAt: range.startAt, endAt: range.endAt } : {}),
      ...(input.search ? { search: input.search } : {}),
    });
    const { rows, count } = pagedRows(result, page, pageSize);
    return {
      annotations: rows.map((row) => {
        const record = asRecord(row);
        return {
          id: str(record.id),
          date: iso(record.date),
          allDay: typeof record.allDay === "boolean" ? record.allDay : true,
          note: typeof record.note === "string" ? record.note : "",
          createdAt: iso(record.createdAt),
        };
      }),
      ...(range ? { range: range.range } : {}),
      ...pageFields(page, pageSize, count),
    };
  },
};

const listSegments: ToolDefinition<
  z.ZodObject<{
    websiteId: typeof websiteIdSchema;
    type: z.ZodOptional<z.ZodType<"segment" | "cohort">>;
    search: z.ZodOptional<z.ZodString>;
  }>
> = {
  name: "list_segments",
  title: "Segments and cohorts",
  description:
    "Saved segments and cohorts for the website. Their IDs can be passed as filters.segment or filters.cohort in the other tools.",
  inputSchema: z.object({
    websiteId: websiteIdSchema,
    type: z.enum(["segment", "cohort"]).optional().describe("Only segments or only cohorts. Defaults to both."),
    search: z.string().optional().describe("Only return entries whose name contains this text."),
  }),
  async handler(input, { client }) {
    const fetchType = (type: "segment" | "cohort") =>
      client.getWebsiteSegments({
        websiteId: input.websiteId,
        type,
        ...(input.search ? { search: input.search } : {}),
      });
    const results = input.type
      ? [await fetchType(input.type)]
      : await Promise.all([fetchType("segment"), fetchType("cohort")]);
    const rows = results.flatMap((result) => asArray(result));
    return {
      segments: rows.map((row) => {
        const record = asRecord(row);
        const definition = record.definition ?? record.parameters;
        return {
          id: str(record.id),
          name: str(record.name),
          type: str(record.type),
          definition:
            typeof definition === "object" && definition !== null ? definition : null,
          createdAt: iso(record.createdAt),
        };
      }),
    };
  },
};

export const coreTools: AnyToolDefinition[] = [
  listWebsites,
  getWebsiteDaterange,
  getWebsiteStats,
  getWebsiteTraffic,
  getWebsiteMetrics,
  getRealtime,
  getEvents,
  getEventStats,
  getEventSeries,
  getEventProperties,
  getSessions,
  getSessionStats,
  getSession,
  getAnnotations,
  listSegments,
] as AnyToolDefinition[];
