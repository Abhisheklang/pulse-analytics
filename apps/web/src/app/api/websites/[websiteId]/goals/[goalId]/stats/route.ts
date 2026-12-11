import { goalStats } from "@/server/analytics/reports";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ website, params, query }) => goalStats(website, params.goalId, query));
