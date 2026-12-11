export type FieldFilter = { field: string; operator: string; value: string };
export type PropertyFilter = { scope: "event" | "session"; key: string; operator: string; value: string };
export type SavedAudience = { id: string; name: string; type: string };

export type FilterState = {
  filters: FieldFilter[];
  propertyFilters: PropertyFilter[];
  match: "all" | "any";
  audiences: SavedAudience[];
};

export const emptyFilters: FilterState = { filters: [], propertyFilters: [], match: "all", audiences: [] };

export const FIELD_OPTIONS = [
  { value: "path", label: "Page path" },
  { value: "referrer", label: "Referrer domain" },
  { value: "title", label: "Page title" },
  { value: "query", label: "Query string" },
  { value: "hostname", label: "Hostname" },
  { value: "event", label: "Event name" },
  { value: "tag", label: "Tag" },
  { value: "browser", label: "Browser" },
  { value: "os", label: "Operating system" },
  { value: "device", label: "Device" },
  { value: "screen", label: "Screen size" },
  { value: "country", label: "Country" },
  { value: "region", label: "Region" },
  { value: "city", label: "City" },
  { value: "language", label: "Language" },
  { value: "distinctId", label: "Distinct ID" },
  { value: "utmSource", label: "Campaign source" },
  { value: "utmMedium", label: "Campaign medium" },
  { value: "utmCampaign", label: "Campaign name" },
  { value: "utmTerm", label: "Campaign term" },
  { value: "utmContent", label: "Campaign content" },
];

export const OPERATOR_OPTIONS = [
  { value: "eq", label: "is" },
  { value: "neq", label: "is not" },
  { value: "contains", label: "contains" },
  { value: "does-not-contain", label: "does not contain" },
  { value: "regex", label: "matches pattern" },
  { value: "not-regex", label: "does not match pattern" },
  { value: "set", label: "is set" },
  { value: "not-set", label: "is not set" },
];

export const PROPERTY_OPERATOR_OPTIONS = [
  ...OPERATOR_OPTIONS,
  { value: "gt", label: "greater than" },
  { value: "lt", label: "less than" },
  { value: "gte", label: "at least" },
  { value: "lte", label: "at most" },
  { value: "before", label: "before date" },
  { value: "after", label: "after date" },
  { value: "true", label: "is true" },
  { value: "false", label: "is false" },
];

export function fieldLabel(field: string) {
  return FIELD_OPTIONS.find((f) => f.value === field)?.label || field;
}
export function operatorLabel(operator: string) {
  return PROPERTY_OPERATOR_OPTIONS.find((o) => o.value === operator)?.label || operator;
}

export function filterQuery(state: FilterState): string {
  const params = new URLSearchParams();
  if (state.filters.length) params.set("filters", JSON.stringify(state.filters));
  if (state.propertyFilters.length) params.set("propertyFilters", JSON.stringify(state.propertyFilters));
  if (state.match === "any") params.set("match", "any");
  const segmentIds = state.audiences.filter((a) => a.type === "segment").map((a) => a.id);
  const cohortIds = state.audiences.filter((a) => a.type === "cohort").map((a) => a.id);
  if (segmentIds.length) params.set("segment", segmentIds.join(","));
  if (cohortIds.length) params.set("cohort", cohortIds.join(","));
  const text = params.toString();
  return text ? `&${text}` : "";
}

export function rangeQuery(range: { start: Date; end: Date }): string {
  const tz = (typeof window !== "undefined" && window.localStorage.getItem("pulse_timezone"))
    || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  return `startAt=${range.start.getTime()}&endAt=${range.end.getTime()}&timezone=${encodeURIComponent(tz)}`;
}
