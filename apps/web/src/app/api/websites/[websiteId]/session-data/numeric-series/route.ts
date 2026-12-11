import { parseRange } from "@/server/analytics";
import { propertyNumericSeries } from "@/server/analytics/traffic";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, website, query }) =>
  propertyNumericSeries("session", websiteId, parseRange(query), query, website.resetAt));
