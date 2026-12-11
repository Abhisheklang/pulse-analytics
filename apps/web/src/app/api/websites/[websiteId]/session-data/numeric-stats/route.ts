import { parseRange } from "@/server/analytics";
import { propertyNumericStats } from "@/server/analytics/traffic";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, website, query }) =>
  propertyNumericStats("session", websiteId, parseRange(query), query, website.resetAt));
