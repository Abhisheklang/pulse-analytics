import { websiteRoute } from "@/server/route";
import { handleGapRoute } from "@/server/gaps";

// Gap stream B: flags, groups, imports, notifications, AI, CAPTCHA and
// the small backend items. Share tokens never reach these operator
// surfaces; update rights are checked per action inside handleGapRoute.
const handler = (method: string) => websiteRoute(async ({ website, user, body, query }) =>
  handleGapRoute({
    method, path: [], website, user,
    body: method === "GET" ? {} : await body(), query,
  }), { share: false });

export const GET = handler("GET");
export const POST = handler("POST");
