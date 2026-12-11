import { websiteRoute } from "@/server/route";
import { engagementReport } from "@/server/batch3";

export const GET = websiteRoute(async ({ websiteId, query }) =>
  engagementReport(websiteId, query));
