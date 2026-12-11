import { getStats, parseRange } from "@/server/analytics";
import { websiteRoute } from "@/server/route";
export const GET = websiteRoute(async ({ websiteId, website, query }) =>
  getStats(websiteId, parseRange(query), query, website.resetAt));
