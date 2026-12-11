import { websiteRoute } from "@/server/route";
import { vitalsReport } from "@/server/pulse";

export const GET = websiteRoute(async ({ website, query }) =>
  vitalsReport({ id: website.id, resetAt: website.resetAt }, query));
