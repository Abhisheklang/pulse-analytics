import { z } from "zod";
import {
  asArray,
  asRecord,
  clampLimit,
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
  str,
  timezoneSchema,
  unitSchema,
  websiteIdSchema,
  type AnyToolDefinition,
  type ToolDefinition,
} from "./shared.js";

const rangeFields = {
  websiteId: websiteIdSchema,
  startAt: dateStringSchema,
  endAt: dateStringSchema.optional().describe("ISO 8601 date or timestamp. Defaults to now."),
};

function funnelSteps(parameters: unknown): Array<Record<string, unknown>> {
  const record = asRecord(parameters);
  const steps = Array.isArray(record.steps) ? record.steps : [];
  return steps.map((step, index) => {
    const entry = asRecord(step);
    const type = str(entry.type);
    return {
      step: index + 1,
      type: type === "page" ? "path" : type,
      value: str(entry.value),
    };
  });
}

function funnelWindowMinutes(record: Record<string, unknown>): number | null {
  const parameters = asRecord(record.parameters);
  if (typeof record.windowMinutes === "number") return record.windowMinutes;
  if (typeof parameters.windowMinutes === "number") return parameters.windowMinutes;
  if (typeof parameters.windowDays === "number") return parameters.windowDays * 24 * 60;
  if (typeof parameters.window === "number") return parameters.window;
  return null;
}

const listFunnels: ToolDefinition<
  z.ZodObject<{
    websiteId: typeof websiteIdSchema;
    search: z.ZodOptional<z.ZodString>;
    page: typeof pageSchema;
    pageSize: typeof pageSizeSchema;
  }>
> = {
  name: "list_funnels",
  title: "Saved funnels",
  description: "Saved funnels for the website, with their steps. Use run_funnel to see how visitors move through one.",
  inputSchema: z.object({
    websiteId: websiteIdSchema,
    search: z.string().optional().describe("Only return funnels whose name contains this text."),
    page: pageSchema,
    pageSize: pageSizeSchema,
  }),
  async handler(input, { client }) {
    const { page, pageSize } = paging(input);
    const result = await client.getWebsiteFunnels({
      websiteId: input.websiteId,
      page,
      pageSize,
      ...(input.search ? { search: input.search } : {}),
    });
    const { rows, count } = pagedRows(result, page, pageSize);
    return {
      funnels: rows.map((row) => {
        const record = asRecord(row);
        return {
          id: str(record.id),
          name: str(record.name),
          description: str(record.description),
          windowMinutes: funnelWindowMinutes(record),
          steps: funnelSteps(record.parameters ?? record),
          createdAt: iso(record.createdAt),
        };
      }),
      ...pageFields(page, pageSize, count),
    };
  },
};

const funnelStepSchema = z.object({
  type: z.enum(["path", "event"]),
  value: z.string().min(1).describe("A page path or event name. A star matches anything."),
});

const runFunnel: ToolDefinition<
  z.ZodObject<{
    websiteId: typeof websiteIdSchema;
    startAt: typeof dateStringSchema;
    endAt: z.ZodOptional<typeof dateStringSchema>;
    funnelId: z.ZodOptional<z.ZodType<string>>;
    steps: z.ZodOptional<z.ZodArray<typeof funnelStepSchema>>;
    windowMinutes: z.ZodOptional<z.ZodNumber>;
    filters: typeof filtersSchema;
  }>
> = {
  name: "run_funnel",
  title: "Run a funnel",
  description:
    "How visitors move through a funnel over a date range, step by step, with drop-off at each step. Give either a saved funnelId from list_funnels or your own ordered steps, not both.",
  inputSchema: z
    .object({
      ...rangeFields,
      funnelId: z.uuid().optional().describe("A saved funnel ID from list_funnels."),
      steps: z
        .array(funnelStepSchema)
        .min(2)
        .max(8)
        .optional()
        .describe("Ordered funnel steps, between 2 and 8."),
      windowMinutes: z
        .number()
        .int()
        .positive()
        .max(43200)
        .optional()
        .describe("Minutes a visitor has to finish the funnel. Defaults to 60. Ignored for saved funnels."),
      filters: filtersSchema,
    })
    .refine((value) => Boolean(value.funnelId) !== Boolean(value.steps), {
      message: "Give exactly one of funnelId or steps.",
    }) as never,
  async handler(input, { client }) {
    const range = parseRange(input.startAt, input.endAt);
    const filters = forwardFilters(input.filters);
    let result: unknown;
    if (input.funnelId) {
      result = await client.getWebsiteSavedFunnelStats({
        websiteId: input.websiteId,
        funnelId: input.funnelId,
        startAt: range.startAt,
        endAt: range.endAt,
        ...filters,
      });
    } else {
      result = await client.getWebsiteFunnelStats({
        websiteId: input.websiteId,
        startAt: range.startAt,
        endAt: range.endAt,
        steps: JSON.stringify(input.steps ?? []),
        window: input.windowMinutes ?? 60,
        ...filters,
      });
    }
    const record = Array.isArray(result) ? asRecord(result[0]) : asRecord(result);
    const rawSteps = asArray(record.steps);
    const steps = rawSteps.map((row, index) => {
      const entry = asRecord(row);
      const visitors = num(entry.visitors);
      const previous =
        index === 0 ? visitors : num(asRecord(rawSteps[index - 1]).visitors);
      const first = num(asRecord(rawSteps[0]).visitors);
      const type = str(entry.type);
      return {
        step: index + 1,
        type: type === "page" ? "path" : type,
        value: str(entry.value),
        visitors,
        previous,
        dropped: index === 0 ? 0 : Math.max(0, previous - visitors),
        dropoffRate:
          index === 0 || previous === 0
            ? 0
            : round(((previous - visitors) / previous) * 100, 1),
        remainingRate: first ? round((visitors / first) * 100, 1) : 0,
      };
    });
    return {
      range: range.range,
      ...(input.funnelId
        ? { funnelId: input.funnelId }
        : { windowMinutes: input.windowMinutes ?? 60 }),
      steps,
    };
  },
};

const getGoals: ToolDefinition<
  z.ZodObject<{
    websiteId: typeof websiteIdSchema;
    goalId: z.ZodOptional<z.ZodType<string>>;
    startAt: z.ZodOptional<typeof dateStringSchema>;
    endAt: z.ZodOptional<typeof dateStringSchema>;
    search: z.ZodOptional<z.ZodString>;
    page: typeof pageSchema;
    pageSize: typeof pageSizeSchema;
    filters: typeof filtersSchema;
  }>
> = {
  name: "get_goals",
  title: "Goals and conversions",
  description:
    "Saved goals for the website. Give startAt to also see conversions, converting visitors and conversion rate for each goal in the range.",
  inputSchema: z.object({
    websiteId: websiteIdSchema,
    goalId: z.uuid().optional().describe("Only return the goal with this ID."),
    startAt: dateStringSchema.optional(),
    endAt: dateStringSchema.optional().describe("ISO 8601 date or timestamp. Defaults to now when startAt is given."),
    search: z.string().optional().describe("Only return goals whose name contains this text."),
    page: pageSchema,
    pageSize: pageSizeSchema,
    filters: filtersSchema,
  }),
  async handler(input, { client }) {
    const { page, pageSize } = paging(input);
    const range = input.startAt ? parseRange(input.startAt, input.endAt) : null;
    const result = await client.getWebsiteGoals({
      websiteId: input.websiteId,
      page,
      pageSize,
      ...(input.search ? { search: input.search } : {}),
    });
    const { rows, count } = pagedRows(result, page, pageSize);
    const visible = input.goalId
      ? rows.filter((row) => asRecord(row).id === input.goalId)
      : rows;
    const goals = await Promise.all(
      visible.map(async (row) => {
        const record = asRecord(row);
        const parameters = asRecord(record.parameters);
        const goal: Record<string, unknown> = {
          id: str(record.id),
          name: str(record.name),
          description: str(record.description),
          type: str(record.goalType ?? parameters.actionType ?? record.type),
          value: str(parameters.value ?? record.value),
          createdAt: iso(record.createdAt),
        };
        if (range && goal.id) {
          const stats = asRecord(
            await client.getWebsiteSavedGoalStats({
              websiteId: input.websiteId,
              goalId: String(goal.id),
              startAt: range.startAt,
              endAt: range.endAt,
              ...forwardFilters(input.filters),
            }),
          );
          const visitors = num(stats.visitors);
          const totalVisitors = num(stats.totalVisitors);
          goal.results = {
            conversions: num(stats.conversions),
            visitors,
            conversionRate:
              typeof stats.conversionRate === "number"
                ? round(stats.conversionRate, 1)
                : totalVisitors
                  ? round((visitors / totalVisitors) * 100, 1)
                  : 0,
          };
        }
        return goal;
      }),
    );
    return {
      goals,
      ...(range ? { range: range.range } : {}),
      ...pageFields(page, pageSize, count),
    };
  },
};

const runJourney: ToolDefinition<
  z.ZodObject<{
    websiteId: typeof websiteIdSchema;
    startAt: typeof dateStringSchema;
    endAt: z.ZodOptional<typeof dateStringSchema>;
    steps: z.ZodOptional<z.ZodNumber>;
    startStep: z.ZodOptional<z.ZodString>;
    endStep: z.ZodOptional<z.ZodString>;
    filters: typeof filtersSchema;
  }>
> = {
  name: "run_journey",
  title: "Visitor journeys",
  description:
    "The paths visitors commonly take through the website, step by step, over a date range.",
  inputSchema: z.object({
    ...rangeFields,
    steps: z
      .number()
      .int()
      .min(2)
      .max(7)
      .optional()
      .describe("How many steps each journey has. Defaults to 3."),
    startStep: z.string().optional().describe("Only journeys starting at this page or event."),
    endStep: z.string().optional().describe("Only journeys ending at this page or event."),
    filters: filtersSchema,
  }),
  async handler(input, { client }) {
    const range = parseRange(input.startAt, input.endAt);
    const steps = input.steps ?? 3;
    const result = await client.getWebsiteJourneys({
      websiteId: input.websiteId,
      startAt: range.startAt,
      endAt: range.endAt,
      steps,
      ...(input.startStep ? { startStep: input.startStep, start: input.startStep } : {}),
      ...(input.endStep ? { endStep: input.endStep, end: input.endStep } : {}),
      ...forwardFilters(input.filters),
    });
    const record = asRecord(result);
    if (Array.isArray(record.journeys)) {
      return {
        range: range.range,
        steps,
        journeys: record.journeys.map((row) => {
          const entry = asRecord(row);
          return {
            steps: Array.isArray(entry.steps) ? entry.steps : [],
            visitors: num(entry.visitors),
          };
        }),
      };
    }
    // Column form: one column per step, each with its most common pages
    // and events. Returned as columns because single journeys cannot be
    // rebuilt from per-step totals.
    const columns = asArray(record.columns).map((column) => {
      const entry = asRecord(column);
      return {
        step: num(entry.step),
        nodes: asArray(entry.nodes).map((node) => {
          const item = asRecord(node);
          return {
            label: str(item.label),
            kind: str(item.kind),
            visits: num(item.visits),
            visitors: num(item.visitors),
          };
        }),
      };
    });
    return { range: range.range, steps, journeys: [], columns };
  },
};

const runRetention: ToolDefinition<
  z.ZodObject<{
    websiteId: typeof websiteIdSchema;
    startAt: typeof dateStringSchema;
    endAt: z.ZodOptional<typeof dateStringSchema>;
    timezone: typeof timezoneSchema;
    filters: typeof filtersSchema;
  }>
> = {
  name: "run_retention",
  title: "Visitor retention",
  description:
    "Whether visitors come back. Each cohort row shows how many of the visitors first seen in that period returned later. Identified users count once across sessions and devices.",
  inputSchema: z.object({
    ...rangeFields,
    timezone: timezoneSchema,
    filters: filtersSchema,
  }),
  async handler(input, { client }) {
    const range = parseRange(input.startAt, input.endAt);
    const result = await client.getWebsiteRetention({
      websiteId: input.websiteId,
      startAt: range.startAt,
      endAt: range.endAt,
      ...(input.timezone ? { timezone: input.timezone } : {}),
      ...forwardFilters(input.filters),
    });
    const record = asRecord(result);
    const rows: Array<Record<string, unknown>> = [];
    if (Array.isArray(result)) {
      for (const row of result) {
        const entry = asRecord(row);
        rows.push({
          cohortDate: iso(entry.cohortDate ?? entry.period ?? entry.date),
          day: num(entry.day ?? entry.offset),
          visitors: num(entry.visitors ?? entry.size),
          returningVisitors: num(entry.returningVisitors ?? entry.returning),
          retentionRate: round(num(entry.retentionRate ?? entry.rate), 1),
        });
      }
    } else {
      const unit = str(record.unit) ?? "day";
      const dayFactor = unit === "week" ? 7 : unit === "month" ? 30 : 1;
      for (const cohort of asArray(record.cohorts)) {
        const entry = asRecord(cohort);
        const size = num(entry.size ?? entry.visitors);
        for (const value of asArray(entry.values)) {
          const point = asRecord(value);
          rows.push({
            cohortDate: iso(entry.period ?? entry.cohortDate ?? entry.date),
            day: num(point.offset) * dayFactor,
            visitors: size,
            returningVisitors: num(point.visitors),
            retentionRate: round(num(point.rate), 1),
          });
        }
      }
    }
    return {
      range: range.range,
      identifiedVisitors: num(record.identifiedVisitors),
      retention: rows,
    };
  },
};

function rankedRows(value: unknown) {
  return asArray(value).map((row) => {
    const record = asRecord(row);
    const name = record.x ?? record.name;
    return {
      name: name === null || name === undefined || name === "" ? "(none)" : String(name),
      value: num(record.value ?? record.conversions ?? record.y ?? record.total),
    };
  });
}

const runAttribution: ToolDefinition<
  z.ZodObject<{
    websiteId: typeof websiteIdSchema;
    startAt: typeof dateStringSchema;
    endAt: z.ZodOptional<typeof dateStringSchema>;
    conversionType: z.ZodType<"path" | "event">;
    conversion: z.ZodString;
    model: z.ZodOptional<z.ZodType<"first-click" | "last-click">>;
    filters: typeof filtersSchema;
  }>
> = {
  name: "run_attribution",
  title: "Conversion attribution",
  description:
    "Where converting visitors came from: referrers, paid ads and campaign tags credited for a page or event conversion, by first click or last click.",
  inputSchema: z.object({
    ...rangeFields,
    conversionType: z.enum(["path", "event"]).describe("Whether the conversion is a page path or an event name."),
    conversion: z.string().min(1).describe("The page path or event name that counts as a conversion."),
    model: z
      .enum(["first-click", "last-click"])
      .optional()
      .describe("Credit the first or the last touch. Defaults to last-click."),
    filters: filtersSchema,
  }),
  async handler(input, { client }) {
    const range = parseRange(input.startAt, input.endAt);
    const model = input.model ?? "last-click";
    const result = asRecord(
      await client.getWebsiteAttribution({
        websiteId: input.websiteId,
        startAt: range.startAt,
        endAt: range.endAt,
        model,
        type: input.conversionType,
        step: input.conversion,
        ...forwardFilters(input.filters),
      }),
    );
    return {
      range: range.range,
      model,
      conversion: { type: input.conversionType, value: input.conversion },
      total: num(result.total ?? result.totalConversions),
      referrers: rankedRows(result.referrers ?? result.referrer),
      paidAds: rankedRows(result.paidAds ?? result.paid_ads),
      utmSources: rankedRows(result.utmSources ?? result.utmSource),
      utmMediums: rankedRows(result.utmMediums ?? result.utmMedium),
      utmCampaigns: rankedRows(result.utmCampaigns ?? result.utmCampaign),
      utmContent: rankedRows(result.utmContent),
      utmTerms: rankedRows(result.utmTerms ?? result.utmTerm),
    };
  },
};

const getRevenue: ToolDefinition<
  z.ZodObject<{
    websiteId: typeof websiteIdSchema;
    startAt: typeof dateStringSchema;
    endAt: z.ZodOptional<typeof dateStringSchema>;
    currency: z.ZodOptional<z.ZodString>;
    unit: typeof unitSchema;
    timezone: typeof timezoneSchema;
    filters: typeof filtersSchema;
  }>
> = {
  name: "get_revenue",
  title: "Revenue",
  description:
    "Revenue totals and trend for a date range, with breakdowns by country, region, referrer and channel.",
  inputSchema: z.object({
    ...rangeFields,
    currency: z
      .string()
      .length(3)
      .optional()
      .describe("Three-letter currency code. Defaults to USD."),
    unit: unitSchema,
    timezone: timezoneSchema,
    filters: filtersSchema,
  }),
  async handler(input, { client }) {
    const range = parseRange(input.startAt, input.endAt);
    const currency = (input.currency ?? "USD").toUpperCase();
    const base = {
      websiteId: input.websiteId,
      startAt: range.startAt,
      endAt: range.endAt,
      currency,
      ...(input.timezone ? { timezone: input.timezone } : {}),
      ...forwardFilters(input.filters),
    };
    const [total, chart, byCountry, byRegion, byReferrer, byChannel] =
      await Promise.all([
        client.getWebsiteRevenueStats(base),
        client.getWebsiteRevenueChart({
          ...base,
          ...(input.unit ? { unit: input.unit } : {}),
        }),
        client.getWebsiteRevenueMetrics({ ...base, type: "country" }),
        client.getWebsiteRevenueMetrics({ ...base, type: "region" }),
        client.getWebsiteRevenueMetrics({ ...base, type: "referrer" }),
        client.getWebsiteRevenueMetrics({ ...base, type: "channel" }),
      ]);
    return {
      range: range.range,
      currency,
      total,
      chart,
      byCountry,
      byRegion,
      byReferrer,
      byChannel,
    };
  },
};

const VITALS = ["lcp", "inp", "cls", "fcp", "ttfb"] as const;

const getPerformance: ToolDefinition<
  z.ZodObject<{
    websiteId: typeof websiteIdSchema;
    startAt: typeof dateStringSchema;
    endAt: z.ZodOptional<typeof dateStringSchema>;
    metric: z.ZodOptional<z.ZodType<(typeof VITALS)[number]>>;
    breakdown: z.ZodOptional<z.ZodType<"path" | "title" | "device" | "browser">>;
    limit: typeof limitSchema;
    unit: typeof unitSchema;
    timezone: typeof timezoneSchema;
    filters: typeof pageviewFiltersSchema;
  }>
> = {
  name: "get_performance",
  title: "Page performance",
  description:
    "Web vitals for the website: largest contentful paint, interaction to next paint, layout shift, first contentful paint and time to first byte, at the 50th, 75th and 95th percentiles. Pick a metric for its trend, or a breakdown to compare pages, devices or browsers.",
  inputSchema: z.object({
    ...rangeFields,
    metric: z.enum(VITALS).optional().describe("One vital to show over time."),
    breakdown: z
      .enum(["path", "title", "device", "browser"])
      .optional()
      .describe("Split one vital by page, title, device or browser."),
    limit: limitSchema,
    unit: unitSchema,
    timezone: timezoneSchema,
    filters: pageviewFiltersSchema,
  }),
  async handler(input, { client }) {
    const range = parseRange(input.startAt, input.endAt);
    const unit = input.unit ?? "day";
    const timezone = input.timezone ?? "UTC";
    const limit = clampLimit(input.limit);
    const base = {
      websiteId: input.websiteId,
      startAt: range.startAt,
      endAt: range.endAt,
      timezone,
      ...forwardFilters(input.filters),
    };
    const breakdownMetric = input.metric ?? (input.breakdown ? "lcp" : undefined);
    const [stats, chart, breakdown] = await Promise.all([
      client.getWebsitePerformanceStats(base),
      input.metric
        ? client.getWebsitePerformanceChart({
            ...base,
            metric: input.metric,
            unit,
          })
        : Promise.resolve(undefined),
      input.breakdown
        ? client.getWebsitePerformanceMetrics({
            ...base,
            metric: breakdownMetric,
            type: input.breakdown,
            limit,
          })
        : Promise.resolve(undefined),
    ]);

    const statsRecord = asRecord(stats);
    const vitalRows = asArray(statsRecord.vitals ?? stats);
    const vitals: Record<string, { p50: number; p75: number; p95: number }> = {};
    let measurements = num(statsRecord.measurements ?? statsRecord.samples);
    for (const metric of VITALS) {
      const row = asRecord(
        vitalRows.find((entry) => asRecord(entry).metric === metric),
      );
      const nested = asRecord(statsRecord[metric]);
      vitals[metric] = {
        p50: num(row.p50 ?? nested.p50),
        p75: num(row.p75 ?? nested.p75),
        p95: num(row.p95 ?? nested.p95),
      };
      measurements = Math.max(measurements, num(row.samples ?? row.measurements));
    }

    const out: Record<string, unknown> = {
      range: range.range,
      measurements,
      vitals,
    };
    if (input.metric) {
      out.series = {
        metric: input.metric,
        unit,
        points: asArray(chart).map((row) => {
          const record = asRecord(row);
          return {
            date: iso(record.x ?? record.date) ?? str(record.x ?? record.date),
            p50: num(record.p50),
            p75: num(record.p75 ?? record.value),
            p95: num(record.p95),
          };
        }),
      };
    }
    if (input.breakdown) {
      out.breakdown = {
        metric: breakdownMetric,
        type: input.breakdown,
        rows: asArray(breakdown)
          .slice(0, limit)
          .map((row) => {
            const record = asRecord(row);
            const name = record.x ?? record.name;
            const metricValue = breakdownMetric
              ? num(record[breakdownMetric])
              : 0;
            return {
              name:
                name === null || name === undefined || name === ""
                  ? "(none)"
                  : String(name),
              measurements: num(record.measurements ?? record.samples),
              p50: num(record.p50) || metricValue,
              p75: num(record.p75) || metricValue,
              p95: num(record.p95) || metricValue,
            };
          }),
      };
    }
    return out;
  },
};


const getEngagement: ToolDefinition<
  z.ZodObject<{
    websiteId: typeof websiteIdSchema;
    days: z.ZodOptional<z.ZodNumber>;
  }>
> = {
  name: "get_engagement",
  title: "Page engagement",
  description:
    "How long visitors stay on each page (visible time only), plus scroll depth, outbound clicks, downloads and form submissions.",
  inputSchema: z.object({
    websiteId: websiteIdSchema,
    days: z.number().int().min(1).max(365).optional()
      .describe("Look back this many days. Defaults to 30."),
  }),
  async handler(input, { client }) {
    const result = await client.getPulseWebsitesWebsiteIdEngagement({
      websiteId: input.websiteId,
      ...(input.days ? { days: input.days } : {}),
    });
    const record = asRecord(result);
    const totals = asRecord(record.totals);
    return {
      days: num(record.days),
      totalPageviews: num(record.totalPageviews),
      visits: num(record.visits),
      averagePageSeconds: num(totals.avgPageSeconds),
      pageTimeCoveragePct: num(totals.pageTimeCoveragePct),
      timeOnPage: asArray(record.pageTime).map((row) => {
        const entry = asRecord(row);
        return {
          path: str(entry.path),
          pageViewsMeasured: num(entry.samples),
          visitors: num(entry.visitors),
          averageSeconds: num(entry.avgSeconds),
          medianSeconds: num(entry.medianSeconds),
          totalSeconds: num(entry.totalSeconds),
        };
      }),
      scrollDepth: asArray(record.scroll).map((row) => {
        const entry = asRecord(row);
        return {
          path: str(entry.path),
          samples: num(entry.samples),
          averageDepthPct: num(entry.avgDepth),
          medianDepthPct: num(entry.medianDepth),
        };
      }),
      outboundClicks: num(totals.outboundClicks),
      downloads: num(totals.downloads),
      formSubmissions: num(totals.formSubmissions),
    };
  },
};

export const reportTools: AnyToolDefinition[] = [
  listFunnels,
  runFunnel,
  getGoals,
  runJourney,
  runRetention,
  getEngagement,
  runAttribution,
  getRevenue,
  getPerformance,
] as AnyToolDefinition[];
