import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import {
  createSharePasswordCookie, createShareToken, sharePasswordCookieName, verifyPassword,
} from "@/server/auth";
import { ApiError, errorResponse, notFound, readJson } from "@/server/errors";
import { assertShareLive, entitySummary, shareShape } from "@/server/entities";
import { clientIpFromHeaders, makeRateLimiter } from "@/server/batch-b";

type Ctx = { params: Promise<{ slug: string }> };

// 10 attempts per address and share in 15 minutes.
const limiter = makeRateLimiter(10, 15 * 60 * 1000);

// Public: check a share password. On success this sets the signed,
// httpOnly password cookie and returns the same payload as POST /api/share,
// so the share page can open straight away. The password itself is only
// ever compared against its stored hash.
export async function POST(req: Request, ctx: Ctx) {
  try {
    const { slug } = await ctx.params;
    const key = `${clientIpFromHeaders(req.headers)}|${slug}`;
    if (!limiter.check(key)) {
      throw new ApiError(429, "rate-limited", "Too many attempts. Wait a few minutes and try again.");
    }
    const body = z.object({ password: z.string().min(1).max(200) }).parse(await readJson(req));
    const share = await prisma.share.findUnique({ where: { slug } });
    if (!share) throw notFound("Share link not found");
    assertShareLive(share);
    if (!share.passwordHash) {
      throw new ApiError(400, "bad-request", "This share link has no password");
    }
    if (!verifyPassword(body.password, share.passwordHash)) {
      throw new ApiError(401, "share-password-wrong", "That password is not right");
    }
    limiter.clear(key);
    const entity = await entitySummary(share.shareType, share.entityId);
    if (!entity) throw notFound("Share link not found");
    const res = NextResponse.json({
      token: await createShareToken(share),
      share: shareShape(share),
      entity,
    });
    const maxAge = share.expiresAt
      ? Math.max(0, Math.min(7 * 86400, Math.floor((share.expiresAt.getTime() - Date.now()) / 1000)))
      : 7 * 86400;
    res.cookies.set(sharePasswordCookieName(share.id), await createSharePasswordCookie(share), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge,
    });
    return res;
  } catch (error) {
    if (error instanceof z.ZodError) {
      return errorResponse(new ApiError(400, "bad-request", "Enter the share password"));
    }
    return errorResponse(error);
  }
}
