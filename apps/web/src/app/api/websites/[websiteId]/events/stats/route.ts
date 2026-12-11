import { parseRange } from "@/server/analytics";
import { eventStats } from "@/server/analytics/traffic";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, website, query }) =>
  eventStats(websiteId, parseRange(query), query, website.resetAt));
