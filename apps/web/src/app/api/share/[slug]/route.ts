import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { ApiError, errorResponse, notFound } from "@/server/errors";
import { hasSharePasswordCookie } from "@/server/auth";
import { assertShareLive, entitySummary, shareShape } from "@/server/entities";
import { clientIpFromHeaders, makeRateLimiter } from "@/server/batch-b";

const limiter = makeRateLimiter(60, 15 * 60 * 1000);
// Without a trusted proxy every caller shares one bucket, so it gets a
// higher ceiling: failed guesses still slow down, one caller cannot
// cheaply lock out every share viewer.
const sharedLimiter = makeRateLimiter(300, 15 * 60 * 1000);
type Ctx = { params: Promise<{ slug: string }> };

// Public: resolve a share slug to its entity and parameters.
export async function GET(req: Request, ctx: Ctx) {
  try {
    const { slug } = await ctx.params;
    const ip = clientIpFromHeaders(req.headers);
    if (ip !== "unknown" ? !limiter.check(ip) : !sharedLimiter.check(ip)) {
      throw new ApiError(429, "rate-limited", "Too many share link attempts. Wait a few minutes and try again.");
    }
    const share = await prisma.share.findUnique({ where: { slug } });
    if (!share) throw notFound("Share link not found");
    if (ip !== "unknown") limiter.clear(ip); else sharedLimiter.clear(ip);
    assertShareLive(share);
    if (share.passwordHash && !(await hasSharePasswordCookie(req, share))) {
      throw new ApiError(401, "share-password-required", "This share link needs a password");
    }
    const entity = await entitySummary(share.shareType, share.entityId);
    if (!entity) throw notFound("Share link not found");
    return NextResponse.json({ share: shareShape(share), entity });
  } catch (error) { return errorResponse(error); }
}
