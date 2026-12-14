import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { createShareToken, hasSharePasswordCookie } from "@/server/auth";
import { ApiError, errorResponse, forbidden, notFound, readJson } from "@/server/errors";
import { assertShareLive, entitySummary, shareShape } from "@/server/entities";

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
    const share = await prisma.share.findUnique({ where: { slug: body.slug.trim() } });
    if (!share) throw notFound("Share link not found");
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
