import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { accessibleWhere, assertBoardWidgetsAccessible, canCreateInTeam, requireUser } from "@/server/auth";
import { ApiError, errorResponse, forbidden, readJson } from "@/server/errors";
import { parseBoardParameters } from "@/server/entities";

const BOARD_TYPES = ["dashboard", "mixed", "website", "pixel", "link"] as const;

export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    const params = new URL(req.url).searchParams;
    const search = params.get("search") || "";
    const teamId = params.get("teamId");
    const rows = await prisma.board.findMany({
      take: 1000,
      where: {
        deletedAt: null,
        ...(await accessibleWhere(user)),
        ...(teamId ? { teamId } : {}),
        ...(search ? { name: { contains: search, mode: "insensitive" as const } } : {}),
      },
      orderBy: { createdAt: "asc" },
    });
    return NextResponse.json(rows);
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    if (user.role === "view-only") throw forbidden("View-only accounts cannot create boards");
    const body = z.object({
      name: z.string().min(1).max(100),
      description: z.string().max(500).nullable().optional(),
      type: z.enum(BOARD_TYPES).optional(),
      parameters: z.unknown().optional(),
      teamId: z.string().uuid().nullable().optional(),
    }).parse(await readJson(req));
    if (body.teamId && !(await canCreateInTeam(user, body.teamId))) {
      throw forbidden("You cannot create boards in that team");
    }
    const parameters = parseBoardParameters(body.parameters);
    await assertBoardWidgetsAccessible(user, parameters);
    const row = await prisma.board.create({
      data: {
        name: body.name.trim(), description: body.description || null,
        type: body.type || "mixed",
        parameters: parameters as object,
        userId: body.teamId ? null : user.id, teamId: body.teamId || null,
        createdBy: user.id,
      },
    });
    return NextResponse.json(row);
  } catch (error) {
    if (error instanceof z.ZodError) return errorResponse(new ApiError(400, "bad-request", "A board name is required"));
    return errorResponse(error);
  }
}
