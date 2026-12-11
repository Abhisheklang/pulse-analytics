import { attribution } from "@/server/analytics/reports";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ website, query }) => attribution(website, query));
