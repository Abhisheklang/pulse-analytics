import { parseRange } from "@/server/analytics";
import { listSessions } from "@/server/analytics/traffic";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, website, query }) =>
  listSessions(websiteId, parseRange(query), query, website.resetAt));
