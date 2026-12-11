import { websiteRoute } from "@/server/route";
import { monthlyCohortsReport } from "@/server/batch3";

export const GET = websiteRoute(async ({ websiteId, query }) =>
  monthlyCohortsReport(websiteId, query));
