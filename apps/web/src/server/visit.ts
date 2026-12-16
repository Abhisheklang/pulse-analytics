import { createHash } from "crypto";

// Visit and page-time rules, kept pure so they can be tested without
// a database. Ingestion supplies the stored facts, this decides.

export function uuidFromHash(input: string) {
  const hash = createHash("sha256").update(input).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

// A visit ends after 30 minutes without tracked activity. The rule is
// a real inactivity window: the tracker cache token covers one page
// load, and the last stored event covers a fresh page load, so a
// return minutes later in the next clock hour stays in the same visit
// and a return after a quiet half hour starts a new one.
export const VISIT_GAP_MS = 30 * 60 * 1000;

export type VisitCache = {
  websiteId: string; sessionId: string; visitId: string; iat: number;
};

export function resolveVisitId(input: {
  sessionId: string;
  now: number;
  cached: VisitCache | null;
  lastEvent: { visitId: string; at: number } | null;
}): string {
  const { sessionId, now, cached, lastEvent } = input;
  if (cached && now - cached.iat <= VISIT_GAP_MS) return cached.visitId;
  if (lastEvent && now - lastEvent.at <= VISIT_GAP_MS) {
    return lastEvent.visitId;
  }
  // The new visit id is derived from the last activity before the
  // gap, so two tabs returning at the same moment after a quiet half
  // hour land in the same new visit instead of racing into two.
  const anchor = lastEvent ? String(lastEvent.at) : "first";
  return uuidFromHash(`${sessionId}:visit:${anchor}`);
}
