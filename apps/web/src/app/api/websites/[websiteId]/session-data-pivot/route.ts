import { parseRange } from "@/server/analytics";
import { propertyPivot } from "@/server/analytics/traffic";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, website, query }) =>
  propertyPivot("session", websiteId, parseRange(query), query, website.resetAt));
