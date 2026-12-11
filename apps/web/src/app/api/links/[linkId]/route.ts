import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { canUpdateEntity, canViewEntity, getAuthUser, requireUser, shareCanViewEntity } from "@/server/auth";
import { ApiError, badRequest, errorResponse, notFound, readJson, unauthorized } from "@/server/errors";
import { slugify } from "@/server/entities";
type Ctx = { params: Promise<{ linkId: string }> };

async function load(id: string) {
  return prisma.link.findFirst({ where: { id, deletedAt: null } });
}

export async function GET(req: Request, ctx: Ctx) {
  try {
    const { linkId } = await ctx.params;
    const row = await load(linkId);
    const signedIn = await getAuthUser(req);
    const user = signedIn?.authScope === "setup" ? null : signedIn;
    const allowed = row && ((user && !user.passwordChangeRequired && await canViewEntity(user, row))
      || await shareCanViewEntity(req, "link", linkId));
    if (!user && !allowed) throw unauthorized();
    if (!row || !allowed) throw notFound("Link not found");
    return NextResponse.json(row);
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req);
    const { linkId } = await ctx.params;
    const row = await load(linkId);
    if (!row || !(await canUpdateEntity(user, row))) throw notFound("Link not found");
    const body = z.object({
      name: z.string().min(1).max(100).optional(),
      url: z.string().url().max(2000).refine((value) => /^https?:\/\//i.test(value), "Only http and https destinations can be used").optional(),
      slug: z.string().min(3).max(60).optional(),
    }).parse(await readJson(req));
    let slug = row.slug;
    if (body.slug) {
      slug = slugify(body.slug);
      const clash = await prisma.link.findUnique({ where: { slug } });
      if (clash && clash.id !== row.id) throw badRequest("That slug is already in use");
    }
    const updated = await prisma.link.update({
      where: { id: row.id },
      data: {
        ...(body.name !== undefined ? { name: body.name.trim() } : {}),
        ...(body.url !== undefined ? { url: body.url } : {}),
        slug,
      },
    });
    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof z.ZodError) return errorResponse(new ApiError(400, "bad-request", "Check the link details"));
    return errorResponse(error);
  }
}

export async function DELETE(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req);
    const { linkId } = await ctx.params;
    const row = await load(linkId);
    if (!row || !(await canUpdateEntity(user, row))) throw notFound("Link not found");
    await prisma.link.update({ where: { id: row.id }, data: { deletedAt: new Date() } });
    return NextResponse.json({ ok: true });
  } catch (error) { return errorResponse(error); }
}
