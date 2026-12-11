import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { ApiError, errorResponse, notFound, readJson } from "@/server/errors";
import { teamShape } from "@/server/teams";

export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    const body = z.object({ accessCode: z.string().min(1).max(60) }).parse(await readJson(req));
    const team = await prisma.team.findFirst({
      where: { accessCode: body.accessCode.trim(), deletedAt: null },
    });
    if (!team) throw notFound("No team matches that access code");
    await prisma.teamUser.upsert({
      where: { teamId_userId: { teamId: team.id, userId: user.id } },
      create: { teamId: team.id, userId: user.id, role: "team-member" },
      update: {},
    });
    return NextResponse.json(await teamShape(team.id, user.id, user.role));
  } catch (error) {
    if (error instanceof z.ZodError) return errorResponse(new ApiError(400, "bad-request", "An access code is required"));
    return errorResponse(error);
  }
}
