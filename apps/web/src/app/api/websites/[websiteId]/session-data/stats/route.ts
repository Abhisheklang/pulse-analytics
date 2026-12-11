import { parseRange } from "@/server/analytics";
import { propertyStats } from "@/server/analytics/traffic";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, website, query }) =>
  propertyStats("session", websiteId, parseRange(query), query, website.resetAt));
