import { parseRange } from "@/server/analytics";
import { propertyFields } from "@/server/analytics/traffic";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, website, query }) =>
  propertyFields("session", websiteId, parseRange(query), query, website.resetAt));
