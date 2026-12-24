// One period parser for report endpoints. The allowed set is a parameter
// because a few reports deliberately exclude the 1 day window; that
// exclusion is stated at the call site instead of hiding in a copy.
export function periodDays(
  query: URLSearchParams, fallback = 30, allowed: number[] = [1, 7, 30, 90],
) {
  const days = Number(query.get("days") || fallback);
  return allowed.includes(days) ? days : fallback;
}
