import { revenueSessions } from "@/server/analytics/reports";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ website, query }) => revenueSessions(website, query), { share: false });
