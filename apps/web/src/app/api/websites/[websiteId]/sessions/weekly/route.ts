import { parseRange } from "@/server/analytics";
import { weeklyHeatmap } from "@/server/analytics/traffic";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, website, query }) =>
  weeklyHeatmap(websiteId, parseRange(query), query, website.resetAt));
