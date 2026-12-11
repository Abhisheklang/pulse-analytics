import { funnelStats } from "@/server/analytics/reports";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ website, params, query }) => funnelStats(website, params.funnelId, query));
