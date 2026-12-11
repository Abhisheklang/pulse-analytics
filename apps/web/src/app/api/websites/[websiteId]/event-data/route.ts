import { parseRange } from "@/server/analytics";
import { listEventData } from "@/server/analytics/traffic";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, website, query }) =>
  listEventData(websiteId, parseRange(query), query, website.resetAt));
