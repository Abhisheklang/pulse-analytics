import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { canUpdateEntity, requireUser } from "@/server/auth";
import { errorResponse, notFound, readJson } from "@/server/errors";
import { createShare, listShares } from "@/server/entities";
type Ctx = { params: Promise<{ boardId: string }> };

async function requireUpdate(req: Request, id: string) {
  const user = await requireUser(req);
  const row = await prisma.board.findFirst({ where: { id, deletedAt: null } });
  if (!row || !(await canUpdateEntity(user, row))) throw notFound("Board not found");
  return row;
}

export async function GET(req: Request, ctx: Ctx) {
  try {
    const { boardId } = await ctx.params;
    await requireUpdate(req, boardId);
    return NextResponse.json(await listShares(boardId, 4));
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request, ctx: Ctx) {
  try {
    const { boardId } = await ctx.params;
    await requireUpdate(req, boardId);
    return NextResponse.json(await createShare(boardId, 4, await readJson(req)));
  } catch (error) { return errorResponse(error); }
}
