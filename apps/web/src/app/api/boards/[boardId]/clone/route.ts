import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { assertBoardWidgetsAccessible, canViewEntity, requireUser } from "@/server/auth";
import { ApiError, errorResponse, forbidden, notFound, readJson } from "@/server/errors";
type Ctx = { params: Promise<{ boardId: string }> };

export async function POST(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req);
    if (user.role === "view-only") throw forbidden("View-only accounts cannot clone boards");
    const { boardId } = await ctx.params;
    const row = await prisma.board.findFirst({ where: { id: boardId, deletedAt: null } });
    if (!row || !(await canViewEntity(user, row))) throw notFound("Board not found");
    const body = z.object({
      name: z.string().min(1).max(100).optional(),
      description: z.string().max(500).nullable().optional(),
    }).parse(await readJson(req).catch(() => ({})));
    await assertBoardWidgetsAccessible(user, row.parameters);
    const copy = await prisma.board.create({
      data: {
        name: body.name?.trim() || `${row.name} copy`,
        description: body.description !== undefined ? body.description : row.description,
        type: row.type,
        parameters: row.parameters as object,
        userId: user.id, teamId: null, createdBy: user.id,
      },
    });
    return NextResponse.json(copy);
  } catch (error) {
    if (error instanceof z.ZodError) return errorResponse(new ApiError(400, "bad-request", "Check the board name"));
    return errorResponse(error);
  }
}
