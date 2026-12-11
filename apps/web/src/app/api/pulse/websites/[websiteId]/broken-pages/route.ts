import { websiteRoute } from "@/server/route";
import { brokenPagesReport } from "@/server/batch2";

export const GET = websiteRoute(async ({ website, query }) =>
  brokenPagesReport({ id: website.id, resetAt: website.resetAt }, query));
