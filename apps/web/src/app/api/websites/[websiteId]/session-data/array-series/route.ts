import { parseRange } from "@/server/analytics";
import { propertyArraySeries } from "@/server/analytics/traffic";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, website, query }) =>
  propertyArraySeries("session", websiteId, parseRange(query), query, website.resetAt));
