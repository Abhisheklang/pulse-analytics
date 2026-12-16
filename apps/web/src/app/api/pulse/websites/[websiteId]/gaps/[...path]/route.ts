import { websiteRoute } from "@/server/route";
import { handleGapRoute } from "@/server/gaps";

// Catch-all under gaps/: flags, groups, imports, notifications, ai,
// captcha, bots, segments, api-keys, usage, transfer, preferences.
// websiteRoute types params as strings, so the path segments arrive
// joined and are split again inside handleGapRoute's caller below.
const inner = (method: string) => websiteRoute(async ({ website, user, body, query, params }) =>
  handleGapRoute({
    method,
    path: String(params.path || "").split("/").filter(Boolean),
    website, user,
    body: method === "GET" ? {} : await body(),
    query,
  }), { share: false });

type Ctx = { params: Promise<{ websiteId: string; path: string[] }> };
const handler = (method: string) => async (req: Request, ctx: Ctx) => {
  const params = await ctx.params;
  return inner(method)(req, {
    params: Promise.resolve({
      websiteId: params.websiteId,
      path: (params.path || []).join("/"),
    }),
  });
};

export const GET = handler("GET");
export const POST = handler("POST");
export const PATCH = handler("PATCH");
export const DELETE = handler("DELETE");
