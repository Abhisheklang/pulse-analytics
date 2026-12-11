import { websiteRoute } from "@/server/route";
import { searchKeywordsReport } from "@/server/batch3";

export const GET = websiteRoute(async ({ websiteId, query }) =>
  searchKeywordsReport(websiteId, query));
