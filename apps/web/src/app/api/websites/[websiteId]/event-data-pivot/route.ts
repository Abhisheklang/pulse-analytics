import { parseRange } from "@/server/analytics";
import { propertyPivot } from "@/server/analytics/traffic";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, website, query }) =>
  propertyPivot("event", websiteId, parseRange(query), query, website.resetAt));
