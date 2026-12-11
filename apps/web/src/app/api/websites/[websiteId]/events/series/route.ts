import { parseRange } from "@/server/analytics";
import { eventSeries } from "@/server/analytics/traffic";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, website, query }) =>
  eventSeries(websiteId, parseRange(query), query, website.resetAt));
