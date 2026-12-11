import { performanceStats } from "@/server/analytics/reports";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ website, query }) => performanceStats(website, query));
