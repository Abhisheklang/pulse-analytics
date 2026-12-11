import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { requireUser, TEAM_ROLES, teamRank } from "@/server/auth";
import { ApiError, badRequest, errorResponse, forbidden, notFound, readJson } from "@/server/errors";
import { requireTeamMember, requireTeamRank, teamShape } from "@/server/teams";
type Ctx = { params: Promise<{ teamId: string }> };

export async function GET(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req);
    const { teamId } = await ctx.params;
    await requireTeamMember(user, teamId);
    const shape = await teamShape(teamId, user.id, user.role);
    return NextResponse.json(shape?.members || []);
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req);
    const { teamId } = await ctx.params;
    const { role: actorRole } = await requireTeamRank(
      user, teamId, 3, "Adding members needs a team manager or owner");
    const body = z.object({
      username: z.string().min(1).max(100).optional(),
      userId: z.string().uuid().optional(),
      role: z.enum(TEAM_ROLES).optional(),
    }).parse(await readJson(req));
    const role = body.role || "team-member";
    if (user.role !== "admin" && teamRank(role) > teamRank(actorRole)) {
      throw forbidden("You cannot grant a role above your own");
    }
    const target = body.userId
      ? await prisma.user.findUnique({ where: { id: body.userId } })
      : body.username
        ? await prisma.user.findUnique({ where: { username: body.username.toLowerCase() } })
        : null;
    if (!target || target.deletedAt) throw notFound("User not found");
    const existing = await prisma.teamUser.findUnique({
      where: { teamId_userId: { teamId, userId: target.id } },
    });
    if (existing) throw badRequest("That user is already in the team");
    await prisma.teamUser.create({ data: { teamId, userId: target.id, role } });
    const shape = await teamShape(teamId, user.id, user.role);
    return NextResponse.json(shape?.members.find((m) => m.userId === target.id));
  } catch (error) {
    if (error instanceof z.ZodError) return errorResponse(new ApiError(400, "bad-request", "A username and a valid role are required"));
    return errorResponse(error);
  }
}
