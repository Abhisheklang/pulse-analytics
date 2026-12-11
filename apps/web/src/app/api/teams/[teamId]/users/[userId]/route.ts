import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { requireUser, TEAM_ROLES, teamRank } from "@/server/auth";
import { ApiError, badRequest, errorResponse, forbidden, notFound, readJson } from "@/server/errors";
import { requireTeamMember, teamShape } from "@/server/teams";
type Ctx = { params: Promise<{ teamId: string; userId: string }> };

async function membership(teamId: string, userId: string) {
  const row = await prisma.teamUser.findUnique({
    where: { teamId_userId: { teamId, userId } },
    include: { user: { select: { username: true, displayName: true } } },
  });
  if (!row) throw notFound("Member not found");
  return row;
}

async function ownerCount(teamId: string) {
  return prisma.teamUser.count({ where: { teamId, role: "team-owner" } });
}

export async function GET(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req);
    const { teamId, userId } = await ctx.params;
    await requireTeamMember(user, teamId);
    const row = await membership(teamId, userId);
    return NextResponse.json({
      userId: row.userId, username: row.user.username,
      displayName: row.user.displayName, role: row.role, createdAt: row.createdAt,
    });
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req);
    const { teamId, userId } = await ctx.params;
    const { role: actorRole } = await requireTeamMember(user, teamId);
    if (teamRank(actorRole) < 3) throw forbidden("Changing roles needs a team manager or owner");
    if (userId === user.id && user.role !== "admin") throw badRequest("You cannot change your own role");
    const row = await membership(teamId, userId);
    const body = z.object({ role: z.enum(TEAM_ROLES) }).parse(await readJson(req));
    if (user.role !== "admin") {
      if (teamRank(body.role) > teamRank(actorRole)) {
        throw forbidden("You cannot grant a role above your own");
      }
      if (teamRank(row.role) >= teamRank(actorRole)) {
        throw forbidden("You cannot change the role of a member at or above your level");
      }
    }
    if (row.role === "team-owner" && body.role !== "team-owner" && await ownerCount(teamId) <= 1) {
      throw badRequest("A team needs at least one owner");
    }
    await prisma.teamUser.update({
      where: { teamId_userId: { teamId, userId } }, data: { role: body.role },
    });
    const shape = await teamShape(teamId, user.id, user.role);
    return NextResponse.json(shape?.members.find((m) => m.userId === userId));
  } catch (error) {
    if (error instanceof z.ZodError) return errorResponse(new ApiError(400, "bad-request", "A valid role is required"));
    return errorResponse(error);
  }
}

export async function DELETE(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req);
    const { teamId, userId } = await ctx.params;
    const { role: actorRole } = await requireTeamMember(user, teamId);
    const leaving = userId === user.id;
    if (!leaving && teamRank(actorRole) < 3) {
      throw forbidden("Removing members needs a team manager or owner");
    }
    const row = await membership(teamId, userId);
    if (!leaving && user.role !== "admin" && teamRank(row.role) >= teamRank(actorRole)) {
      throw forbidden("You cannot remove a member at or above your level");
    }
    if (row.role === "team-owner" && await ownerCount(teamId) <= 1) {
      throw badRequest("A team needs at least one owner. Make another member an owner first.");
    }
    await prisma.teamUser.delete({ where: { teamId_userId: { teamId, userId } } });
    return NextResponse.json({ ok: true });
  } catch (error) { return errorResponse(error); }
}
