import { websiteRoute } from "@/server/route";
import { insights } from "@/server/pulse";

export const GET = websiteRoute(async ({ website, query }) =>
  insights({ id: website.id, resetAt: website.resetAt }, query));
