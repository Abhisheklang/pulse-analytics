import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { ApiError, errorResponse, notFound } from "@/server/errors";
import { hasSharePasswordCookie } from "@/server/auth";
import { assertShareLive, entitySummary, shareShape } from "@/server/entities";
type Ctx = { params: Promise<{ slug: string }> };

// Public: resolve a share slug to its entity and parameters.
export async function GET(req: Request, ctx: Ctx) {
  try {
    const { slug } = await ctx.params;
    const share = await prisma.share.findUnique({ where: { slug } });
    if (!share) throw notFound("Share link not found");
    assertShareLive(share);
    if (share.passwordHash && !(await hasSharePasswordCookie(req, share))) {
      throw new ApiError(401, "share-password-required", "This share link needs a password");
    }
    const entity = await entitySummary(share.shareType, share.entityId);
    if (!entity) throw notFound("Share link not found");
    return NextResponse.json({ share: shareShape(share), entity });
  } catch (error) { return errorResponse(error); }
}
