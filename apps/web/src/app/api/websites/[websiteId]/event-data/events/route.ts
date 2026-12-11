import { parseRange } from "@/server/analytics";
import { propertyEvents } from "@/server/analytics/traffic";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, website, query }) =>
  propertyEvents(websiteId, parseRange(query), query, website.resetAt));
