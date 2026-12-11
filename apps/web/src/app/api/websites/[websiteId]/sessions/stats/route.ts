import { parseRange } from "@/server/analytics";
import { sessionStats } from "@/server/analytics/traffic";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, website, query }) =>
  sessionStats(websiteId, parseRange(query), query, website.resetAt));
