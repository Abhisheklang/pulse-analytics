import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { createShareToken } from "@/server/auth";
import { ApiError, errorResponse, notFound, readJson } from "@/server/errors";
import { assertShareLive, entitySummary, shareShape } from "@/server/entities";

// Public: exchange a share slug for a read-only token and the entity summary.
export async function POST(req: Request) {
  try {
    const body = z.object({ slug: z.string().min(1).max(60) }).parse(await readJson(req));
    const share = await prisma.share.findUnique({ where: { slug: body.slug.trim() } });
    if (!share) throw notFound("Share link not found");
    assertShareLive(share);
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
