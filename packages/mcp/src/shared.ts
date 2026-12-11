import { z } from "zod";
import type { PulseClient } from "@pulselytics/api-client";
import type { McpLogger } from "./logger.js";
import { McpToolError } from "./errors.js";

export interface ToolContext {
  client: PulseClient;
  logger: McpLogger;
  identity?: { userId?: string; clientId?: string; requestId?: string };
}

export interface ToolAnnotations {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
  [key: string]: unknown;
}

export interface ToolDefinition<Schema extends z.ZodObject<z.ZodRawShape>> {
  name: string;
  title: string;
  description: string;
  inputSchema: Schema;
  annotations?: ToolAnnotations;
  handler: (
    input: z.infer<Schema>,
    context: ToolContext,
  ) => Promise<Record<string, unknown>>;
}

export type AnyToolDefinition = ToolDefinition<z.ZodObject<z.ZodRawShape>>;

export const websiteIdSchema = z
  .uuid()
  .describe("The website ID. Use list_websites first if you do not have it.");

export const dateStringSchema = z
  .string()
  .min(4)
  .describe("ISO 8601 date or timestamp, for example 2026-11-01 or 2026-11-01T00:00:00Z.");

export const timezoneSchema = z
  .string()
  .min(1)
  .optional()
  .describe("IANA timezone name, for example Europe/London.");

export const unitSchema = z
  .enum(["minute", "hour", "day", "month", "year"])
  .optional()
  .describe("Time bucket size for series data.");

export const compareSchema = z
  .enum(["prev", "yoy"])
  .optional()
  .describe("Comparison period: the previous period of the same length, or the same period last year.");

export const pageSchema = z
  .number()
  .int()
  .positive()
  .optional()
  .describe("Page number, starting at 1. Defaults to 1.");

export const pageSizeSchema = z
  .number()
  .int()
  .positive()
  .max(100)
  .optional()
  .describe("Rows per page, at most 100. Defaults to 20.");

export const limitSchema = z
  .number()
  .int()
  .positive()
  .max(500)
  .optional()
  .describe("Most rows to return, at most 500. Defaults to 20.");

const filterFields = {
  path: z.string().optional(),
  referrer: z.string().optional(),
  title: z.string().optional(),
  query: z.string().optional(),
  hostname: z.string().optional(),
  tag: z.string().optional(),
  browser: z.string().optional(),
  os: z.string().optional(),
  device: z.string().optional(),
  country: z.string().optional(),
  region: z.string().optional(),
  city: z.string().optional(),
  language: z.string().optional(),
  distinctId: z.string().optional(),
  utmSource: z.string().optional(),
  utmMedium: z.string().optional(),
  utmCampaign: z.string().optional(),
  utmContent: z.string().optional(),
  utmTerm: z.string().optional(),
  segment: z.uuid().optional(),
  cohort: z.uuid().optional(),
  match: z.enum(["all", "any"]).optional(),
};

const filtersDescription =
  "Optional filters. Values match exactly by default. Prefix a value with neq. for not equal, c. for contains, dnc. for does not contain, re. for a regular expression, or nre. for a negated regular expression. Separate several exact values with commas.";

export const filtersSchema = z
  .strictObject({ ...filterFields, event: z.string().optional() })
  .optional()
  .describe(filtersDescription);

export const pageviewFiltersSchema = z
  .strictObject(filterFields)
  .optional()
  .describe(filtersDescription);

export type Filters = z.infer<typeof filtersSchema>;

export function forwardFilters(
  filters: Filters | Record<string, unknown> | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!filters) return out;
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === null) continue;
    const text = String(value).trim();
    if (!text) continue;
    out[key] = text;
  }
  return out;
}

export interface DateRange {
  startAt: number;
  endAt: number;
  range: { startAt: string; endAt: string };
}

export function parseDate(value: string, field: string): number {
  const time = Date.parse(value);
  if (Number.isNaN(time)) {
    throw new McpToolError(
      "invalid_date",
      `The ${field} value "${value}" is not a date I can read. Use an ISO 8601 date or timestamp.`,
    );
  }
  return time;
}

export function parseRange(startAt: string, endAt?: string): DateRange {
  const start = parseDate(startAt, "startAt");
  const end = endAt === undefined ? Date.now() : parseDate(endAt, "endAt");
  if (end <= start) {
    throw new McpToolError(
      "invalid_date_range",
      "endAt must be after startAt. Check the date range and try again.",
    );
  }
  return {
    startAt: start,
    endAt: end,
    range: {
      startAt: new Date(start).toISOString(),
      endAt: new Date(end).toISOString(),
    },
  };
}

export function paging(input: { page?: number; pageSize?: number }): {
  page: number;
  pageSize: number;
} {
  return {
    page: Math.max(1, Math.floor(input.page ?? 1)),
    pageSize: Math.min(100, Math.max(1, Math.floor(input.pageSize ?? 20))),
  };
}

export function clampLimit(limit?: number): number {
  return Math.min(500, Math.max(1, Math.floor(limit ?? 20)));
}

export function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function asArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  const record = asRecord(value);
  if (Array.isArray(record.data)) return record.data;
  return [];
}

export interface PagedRows {
  rows: unknown[];
  count: number;
}

export function pagedRows(value: unknown, page: number, pageSize: number): PagedRows {
  if (Array.isArray(value)) {
    // A bare list carries no total. When it holds more than one page the
    // server ignored paging, so slice here; otherwise report what came back.
    if (value.length > pageSize) {
      const start = (page - 1) * pageSize;
      return { rows: value.slice(start, start + pageSize), count: value.length };
    }
    return { rows: value, count: (page - 1) * pageSize + value.length };
  }
  const record = asRecord(value);
  const rows = Array.isArray(record.data) ? record.data : [];
  const count = typeof record.count === "number" ? record.count : rows.length;
  return { rows, count };
}

export function pageFields(page: number, pageSize: number, count: number) {
  return { page, pageSize, count, hasMore: page * pageSize < count };
}

export function num(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  const record = asRecord(value);
  if ("value" in record) return num(record.value);
  return 0;
}

export function str(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

export function iso(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return null;
  const time =
    typeof value === "number" ? value : Date.parse(String(value));
  if (Number.isNaN(time)) return null;
  return new Date(time).toISOString();
}

export function round(value: number, places: number): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

export const DATA_TYPE_NAMES: Record<number, string> = {
  1: "string",
  2: "number",
  3: "boolean",
  4: "date",
  5: "array",
};

export const DATA_TYPE_CODES: Record<string, number> = {
  string: 1,
  number: 2,
  boolean: 3,
  date: 4,
  array: 5,
};

export function sessionShape(row: unknown): Record<string, unknown> {
  const record = asRecord(row);
  return {
    id: str(record.id),
    firstAt: iso(record.firstAt ?? record.firstSeen ?? record.createdAt),
    lastAt: iso(record.lastAt ?? record.lastSeen ?? record.updatedAt),
    visits: num(record.visits),
    views: num(record.views ?? record.pageviews),
    events: num(record.events),
    hostname: str(record.hostname),
    browser: str(record.browser),
    os: str(record.os),
    device: str(record.device),
    screen: str(record.screen),
    language: str(record.language),
    country: str(record.country),
    region: str(record.region),
    city: str(record.city),
    distinctId: str(record.distinctId),
  };
}
