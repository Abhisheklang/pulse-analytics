import { parseRange } from "@/server/analytics";
import { propertyValues } from "@/server/analytics/traffic";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, website, query }) =>
  propertyValues("session", websiteId, parseRange(query), query, website.resetAt));
