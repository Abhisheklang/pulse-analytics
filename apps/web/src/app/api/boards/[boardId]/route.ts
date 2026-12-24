import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { assertBoardWidgetsAccessible, canCreateInTeam, canUpdateEntity, canViewEntity, getAuthUser, requireUser, shareCanViewEntity } from "@/server/auth";
import { twoFactorStatus } from "@/server/twofactor";
import { ApiError, errorResponse, forbidden, notFound, readJson, unauthorized } from "@/server/errors";
import { parseBoardParameters } from "@/server/entities";
type Ctx = { params: Promise<{ boardId: string }> };

async function load(id: string) {
  return prisma.board.findFirst({ where: { id, deletedAt: null } });
}

export async function GET(req: Request, ctx: Ctx) {
  try {
    const { boardId } = await ctx.params;
    const row = await load(boardId);
    const signedIn = await getAuthUser(req);
    let user = signedIn?.authScope === "setup" ? null : signedIn;
    if (user?.authVia === "session") {
      const status = await twoFactorStatus(user);
      if (status.required && !status.enabled) user = null;
    }
    const allowed = row && ((user && !user.passwordChangeRequired && await canViewEntity(user, row))
      || await shareCanViewEntity(req, "board", boardId));
    if (!user && !allowed) throw unauthorized();
    if (!row || !allowed) throw notFound("Board not found");
    return NextResponse.json(row);
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req);
    const { boardId } = await ctx.params;
    const row = await load(boardId);
    if (!row || !(await canUpdateEntity(user, row))) throw notFound("Board not found");
    const body = z.object({
      name: z.string().min(1).max(100).optional(),
      description: z.string().max(500).nullable().optional(),
      type: z.enum(["dashboard", "mixed", "website", "pixel", "link"]).optional(),
      parameters: z.unknown().optional(),
      teamId: z.string().uuid().nullable().optional(),
    }).parse(await readJson(req));
    let ownership: { userId: string | null; teamId: string | null } | undefined;
    if (body.teamId !== undefined && body.teamId !== row.teamId) {
      if (body.teamId) {
        if (!(await canCreateInTeam(user, body.teamId))) {
          throw forbidden("You cannot move this board into that team");
        }
        ownership = { userId: null, teamId: body.teamId };
      } else {
        ownership = { userId: user.id, teamId: null };
      }
    }
    if (body.parameters !== undefined) {
      await assertBoardWidgetsAccessible(user, parseBoardParameters(body.parameters));
    }
    const updated = await prisma.board.update({
      where: { id: row.id },
      data: {
        ...(body.name !== undefined ? { name: body.name.trim() } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.type !== undefined ? { type: body.type } : {}),
        ...(body.parameters !== undefined
          ? { parameters: parseBoardParameters(body.parameters) as object } : {}),
        ...(ownership || {}),
      },
    });
    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof z.ZodError) return errorResponse(new ApiError(400, "bad-request", "Check the board details"));
    return errorResponse(error);
  }
}

export async function DELETE(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req);
    const { boardId } = await ctx.params;
    const row = await load(boardId);
    if (!row || !(await canUpdateEntity(user, row))) throw notFound("Board not found");
    await prisma.board.update({ where: { id: row.id }, data: { deletedAt: new Date() } });
    return NextResponse.json({ ok: true });
  } catch (error) { return errorResponse(error); }
}
