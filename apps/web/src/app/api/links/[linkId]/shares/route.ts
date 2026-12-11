import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { canUpdateEntity, requireUser } from "@/server/auth";
import { errorResponse, notFound, readJson } from "@/server/errors";
import { createShare, listShares } from "@/server/entities";
type Ctx = { params: Promise<{ linkId: string }> };

async function requireUpdate(req: Request, id: string) {
  const user = await requireUser(req);
  const row = await prisma.link.findFirst({ where: { id, deletedAt: null } });
  if (!row || !(await canUpdateEntity(user, row))) throw notFound("Link not found");
  return row;
}

export async function GET(req: Request, ctx: Ctx) {
  try {
    const { linkId } = await ctx.params;
    await requireUpdate(req, linkId);
    return NextResponse.json(await listShares(linkId, 2));
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request, ctx: Ctx) {
  try {
    const { linkId } = await ctx.params;
    await requireUpdate(req, linkId);
    return NextResponse.json(await createShare(linkId, 2, await readJson(req)));
  } catch (error) { return errorResponse(error); }
}
