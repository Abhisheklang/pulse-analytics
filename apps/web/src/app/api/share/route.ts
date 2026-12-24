import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { createShareToken, hasSharePasswordCookie } from "@/server/auth";
import { ApiError, errorResponse, forbidden, notFound, readJson } from "@/server/errors";
import { assertShareLive, entitySummary, shareShape } from "@/server/entities";
import { clientIpFromHeaders, makeRateLimiter } from "@/server/batch-b";

// Slug guessing is throttled per address. Successful exchanges of a
// known slug are not counted against the caller for long: the bucket
// clears on success, and the limit is sized for a shared office address
// opening share links. Older short slugs keep working under the same
// throttle; new user-chosen slugs need at least 10 characters.
const limiter = makeRateLimiter(60, 15 * 60 * 1000);
// Without a trusted proxy every caller shares one bucket, so it gets a
// higher ceiling: failed guesses still slow down, one caller cannot
// cheaply lock out every share viewer.
const sharedLimiter = makeRateLimiter(300, 15 * 60 * 1000);

// Public: exchange a share slug for a read-only token and the entity summary.
// A password-protected share only exchanges after the authenticate endpoint
// has set its signed cookie. An embed exchange additionally needs the share
// marked embeddable and without a password, since a cross-site frame cannot
// carry the password cookie.
export async function POST(req: Request) {
  try {
    const body = z.object({
      slug: z.string().min(1).max(60), embed: z.boolean().optional(),
    }).parse(await readJson(req));
    const ip = clientIpFromHeaders(req.headers);
    if (ip !== "unknown" ? !limiter.check(ip) : !sharedLimiter.check(ip)) {
      throw new ApiError(429, "rate-limited", "Too many share link attempts. Wait a few minutes and try again.");
    }
    const share = await prisma.share.findUnique({ where: { slug: body.slug.trim() } });
    if (!share) throw notFound("Share link not found");
    if (ip !== "unknown") limiter.clear(ip); else sharedLimiter.clear(ip);
    assertShareLive(share);
    if (body.embed && (!share.embeddable || share.passwordHash)) {
      throw forbidden("This share cannot be embedded");
    }
    if (share.passwordHash && !(await hasSharePasswordCookie(req, share))) {
      throw new ApiError(401, "share-password-required", "This share link needs a password");
    }
    const entity = await entitySummary(share.shareType, share.entityId);
    if (!entity) throw notFound("Share link not found");
    return NextResponse.json({
      token: await createShareToken(share),
      share: shareShape(share),
      entity,
    });
  } catch (error) {
    if (error instanceof z.ZodError) return errorResponse(new ApiError(400, "bad-request", "A share slug is required"));
    return errorResponse(error);
  }
}
