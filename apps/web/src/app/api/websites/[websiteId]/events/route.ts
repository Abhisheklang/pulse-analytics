import { parseRange } from "@/server/analytics";
import { listEvents } from "@/server/analytics/traffic";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, website, query }) =>
  listEvents(websiteId, parseRange(query), query, website.resetAt));
