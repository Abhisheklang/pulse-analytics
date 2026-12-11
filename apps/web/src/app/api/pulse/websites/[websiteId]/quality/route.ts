import { websiteRoute } from "@/server/route";
import { dataQuality } from "@/server/pulse";

export const GET = websiteRoute(async ({ website, query }) =>
  dataQuality({ id: website.id, resetAt: website.resetAt }, query));
