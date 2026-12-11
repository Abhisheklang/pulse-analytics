import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { canUpdateEntity, canViewEntity, getAuthUser, requireUser, shareCanViewEntity } from "@/server/auth";
import { ApiError, badRequest, errorResponse, notFound, readJson, unauthorized } from "@/server/errors";
import { slugify } from "@/server/entities";
type Ctx = { params: Promise<{ pixelId: string }> };

async function load(id: string) {
  return prisma.pixel.findFirst({ where: { id, deletedAt: null } });
}

export async function GET(req: Request, ctx: Ctx) {
  try {
    const { pixelId } = await ctx.params;
    const row = await load(pixelId);
    const signedIn = await getAuthUser(req);
    const user = signedIn?.authScope === "setup" ? null : signedIn;
    const allowed = row && ((user && !user.passwordChangeRequired && await canViewEntity(user, row))
      || await shareCanViewEntity(req, "pixel", pixelId));
    if (!user && !allowed) throw unauthorized();
    if (!row || !allowed) throw notFound("Pixel not found");
    return NextResponse.json(row);
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req);
    const { pixelId } = await ctx.params;
    const row = await load(pixelId);
    if (!row || !(await canUpdateEntity(user, row))) throw notFound("Pixel not found");
    const body = z.object({
      name: z.string().min(1).max(100).optional(),
      
      slug: z.string().min(3).max(60).optional(),
    }).parse(await readJson(req));
    let slug = row.slug;
    if (body.slug) {
      slug = slugify(body.slug);
      const clash = await prisma.pixel.findUnique({ where: { slug } });
      if (clash && clash.id !== row.id) throw badRequest("That slug is already in use");
    }
    const updated = await prisma.pixel.update({
      where: { id: row.id },
      data: {
        ...(body.name !== undefined ? { name: body.name.trim() } : {}),
        
        slug,
      },
    });
    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof z.ZodError) return errorResponse(new ApiError(400, "bad-request", "Check the pixel details"));
    return errorResponse(error);
  }
}

export async function DELETE(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req);
    const { pixelId } = await ctx.params;
    const row = await load(pixelId);
    if (!row || !(await canUpdateEntity(user, row))) throw notFound("Pixel not found");
    await prisma.pixel.update({ where: { id: row.id }, data: { deletedAt: new Date() } });
    return NextResponse.json({ ok: true });
  } catch (error) { return errorResponse(error); }
}
