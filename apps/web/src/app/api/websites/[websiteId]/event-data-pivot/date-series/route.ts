import { parseRange } from "@/server/analytics";
import { propertyDateSeries } from "@/server/analytics/traffic";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, website, query }) =>
  propertyDateSeries("event", websiteId, parseRange(query), query, website.resetAt));
