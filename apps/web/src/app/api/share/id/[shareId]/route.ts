import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { hashPassword, requireUser } from "@/server/auth";
import { ApiError, errorResponse, notFound, readJson } from "@/server/errors";
import { requireShareUpdate, shareExpirySchema, shareParametersSchema, sharePasswordSchema, shareShape } from "@/server/entities";
type Ctx = { params: Promise<{ shareId: string }> };

async function load(req: Request, shareId: string) {
  const user = await requireUser(req);
  const share = await prisma.share.findUnique({ where: { id: shareId } });
  if (!share) throw notFound("Share not found");
  await requireShareUpdate(user, share);
  return share;
}

export async function GET(req: Request, ctx: Ctx) {
  try {
    const { shareId } = await ctx.params;
    return NextResponse.json(shareShape(await load(req, shareId)));
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request, ctx: Ctx) {
  try {
    const { shareId } = await ctx.params;
    const share = await load(req, shareId);
    const body = z.object({
      name: z.string().min(1).max(100).optional(),
      parameters: shareParametersSchema.optional(),
      expiresAt: shareExpirySchema,
      password: sharePasswordSchema,
      embeddable: z.boolean().optional(),
    }).parse(await readJson(req));
    const updated = await prisma.share.update({
      where: { id: share.id },
      data: {
        ...(body.name !== undefined ? { name: body.name.trim() } : {}),
        ...(body.parameters !== undefined ? { parameters: body.parameters as object } : {}),
        ...(body.expiresAt !== undefined
          ? { expiresAt: body.expiresAt ? new Date(body.expiresAt) : null } : {}),
        // password: a string sets it (hashed), null clears it, absent keeps it.
        ...(body.password !== undefined
          ? { passwordHash: body.password ? hashPassword(body.password) : null } : {}),
        ...(body.embeddable !== undefined ? { embeddable: body.embeddable } : {}),
      },
    });
    return NextResponse.json(shareShape(updated));
  } catch (error) {
    if (error instanceof z.ZodError) return errorResponse(new ApiError(400, "bad-request", "Check the share details"));
    return errorResponse(error);
  }
}

export async function DELETE(req: Request, ctx: Ctx) {
  try {
    const { shareId } = await ctx.params;
    const share = await load(req, shareId);
    await prisma.share.delete({ where: { id: share.id } });
    return NextResponse.json({ ok: true });
  } catch (error) { return errorResponse(error); }
}
