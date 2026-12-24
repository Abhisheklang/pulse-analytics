import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { ApiError, badRequest, errorResponse, forbidden, readJson } from "@/server/errors";
import { randomSlug } from "@/server/entities";
import { isStrongAccessCode } from "@/server/batch-b";
import { teamShape } from "@/server/teams";

export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    const memberships = await prisma.teamUser.findMany({
      where: { userId: user.id, team: { deletedAt: null } },
      select: { teamId: true }, orderBy: { createdAt: "asc" },
    });
    const teams = await Promise.all(memberships.map((m) => teamShape(m.teamId, user.id, user.role)));
    return NextResponse.json(teams.filter(Boolean));
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    if (user.role === "view-only") throw forbidden("View-only accounts cannot create teams");
    const body = z.object({
      name: z.string().min(1).max(100),
      accessCode: z.string().min(12).max(60).nullable().optional(),
    }).parse(await readJson(req));
    if (body.accessCode && !isStrongAccessCode(body.accessCode)) {
      throw badRequest("Access codes need at least 12 characters with letters and numbers, or leave it blank for a generated code");
    }
    let accessCode = body.accessCode === undefined ? randomSlug(16) : body.accessCode;
    if (accessCode) {
      const clash = await prisma.team.findUnique({ where: { accessCode } });
      if (clash) throw badRequest("That access code is already in use");
    }
    const team = await prisma.team.create({
      data: {
        name: body.name.trim(), accessCode,
        members: { create: { userId: user.id, role: "team-owner" } },
      },
    });
    return NextResponse.json(await teamShape(team.id, user.id, user.role));
  } catch (error) {
    if (error instanceof z.ZodError) return errorResponse(new ApiError(400, "bad-request", "A team name is required"));
    return errorResponse(error);
  }
}
