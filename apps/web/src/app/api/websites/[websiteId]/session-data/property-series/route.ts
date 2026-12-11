import { parseRange } from "@/server/analytics";
import { propertySeries } from "@/server/analytics/traffic";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, website, query }) =>
  propertySeries("session", websiteId, parseRange(query), query, website.resetAt));
