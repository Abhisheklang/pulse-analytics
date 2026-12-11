import { NextResponse } from "next/server";
import { assertApiKeyScope, getAuthUser, getWebsiteForUser, requireUser, shareCanViewWebsite } from "./auth";
import { prisma } from "./db";
import { errorResponse, forbidden, notFound, readJson, unauthorized } from "./errors";

type Ctx = { params: Promise<Record<string, string>> };
type Handler = (args: {
  req: Request;
  user: Awaited<ReturnType<typeof requireUser>>;
  website: NonNullable<Awaited<ReturnType<typeof getWebsiteForUser>>>;
  websiteId: string;
  params: Record<string, string>;
  query: URLSearchParams;
  body: () => Promise<Record<string, unknown>>;
}) => Promise<unknown>;

// Shared wrapper for website-scoped routes: sign-in, access check, error shape.
// Read routes also accept a share token scoped to this website (or to a board
// that includes it). Share callers never reach update routes.
export function websiteRoute(handler: Handler, options: { update?: boolean; share?: boolean } = {}) {
  return async (req: Request, ctx: Ctx) => {
    try {
      const params = await ctx.params;
      const websiteId = params.websiteId;
      const signedIn = await getAuthUser(req);
      if (signedIn) assertApiKeyScope(req, signedIn);
      if (signedIn?.passwordChangeRequired) throw forbidden("Password change required");
      if (signedIn?.authScope === "setup") throw forbidden("Two-factor setup required");
      let user = signedIn;
      let website = user ? await getWebsiteForUser(user, websiteId, options.update) : null;
      if (!website && !options.update && options.share !== false && req.method === "GET" && await shareCanViewWebsite(req, websiteId)) {
        website = await prisma.website.findFirst({ where: { id: websiteId, deletedAt: null } });
        // Handlers on read routes do not use the user; a placeholder keeps the
        // shape without granting any account rights.
        user = user || ({ id: "", username: "share", role: "view-only" } as NonNullable<typeof user>);
      }
      if (!user) throw unauthorized();
      if (!website) throw notFound("Website not found");
      const result = await handler({
        req, user, website, websiteId, params,
        query: new URL(req.url).searchParams,
        body: async () => (await readJson(req)) as Record<string, unknown>,
      });
      return NextResponse.json(result ?? { ok: true });
    } catch (error) {
      return errorResponse(error);
    }
  };
}
