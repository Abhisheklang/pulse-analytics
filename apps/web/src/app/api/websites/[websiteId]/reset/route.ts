import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { getWebsiteForUser, requireUser } from "@/server/auth";
import { errorResponse, notFound, readJson } from "@/server/errors";
type Ctx = { params: Promise<{ websiteId: string }> };
export async function POST(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req);
    const { websiteId } = await ctx.params;
    const website = await getWebsiteForUser(user, websiteId, true);
    if (!website) throw notFound("Website not found");
    await prisma.website.update({ where: { id: websiteId }, data: { resetAt: new Date() } }); return NextResponse.json({ ok: true });
  } catch (error) { return errorResponse(error); }
}
