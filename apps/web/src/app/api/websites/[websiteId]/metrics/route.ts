import { getMetrics, parseRange } from "@/server/analytics";
import { websiteRoute } from "@/server/route";
export const GET = websiteRoute(async ({ websiteId, website, query }) =>
  getMetrics(websiteId, parseRange(query), query, website.resetAt, false));
