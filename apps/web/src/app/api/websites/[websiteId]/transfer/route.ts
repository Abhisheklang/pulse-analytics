import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { getWebsiteForUser, requireUser, teamRank, teamRoleOf } from "@/server/auth";
import { errorResponse, forbidden, notFound, readJson } from "@/server/errors";
type Ctx = { params: Promise<{ websiteId: string }> };

// Move a website to a team, back to the caller, or to another user.
// Into a team needs manager rank there. Out of a team needs manager rank in
// the source team, so a plain member cannot walk away with a team website.
export async function POST(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req);
    const { websiteId } = await ctx.params;
    const website = await getWebsiteForUser(user, websiteId, true);
    if (!website) throw notFound("Website not found");
    const data = await readJson(req) as { teamId?: string | null; username?: string; userId?: string };

    if (data.teamId) {
      const team = await prisma.team.findFirst({ where: { id: data.teamId, deletedAt: null } });
      if (!team) throw notFound("Team not found");
      if (user.role !== "admin" && teamRank(await teamRoleOf(user.id, team.id)) < 3) {
        throw forbidden("Transferring into a team needs a team manager or owner");
      }
      const updated = await prisma.website.update({
        where: { id: websiteId }, data: { userId: null, teamId: team.id },
      });
      return NextResponse.json(updated);
    }

    if (website.teamId && user.role !== "admin"
      && teamRank(await teamRoleOf(user.id, website.teamId)) < 3) {
      throw forbidden("Transferring out of a team needs a team manager or owner");
    }
    let targetId = user.id;
    if (data.username) {
      const target = await prisma.user.findUnique({
        where: { username: String(data.username).toLowerCase() },
      });
      if (!target || target.deletedAt) throw notFound("User not found");
      targetId = target.id;
    } else if (data.userId && data.userId !== user.id) {
      if (user.role !== "admin") throw forbidden("Only an admin can transfer to another user by id");
      targetId = data.userId;
    }
    const updated = await prisma.website.update({
      where: { id: websiteId }, data: { userId: targetId, teamId: null },
    });
    return NextResponse.json(updated);
  } catch (error) { return errorResponse(error); }
}
