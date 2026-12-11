import { prisma } from "./db";
import { teamRank, teamRoleOf } from "./auth";
import { forbidden, notFound } from "./errors";

export async function teamShape(teamId: string, viewerId: string, viewerRole: string) {
  const team = await prisma.team.findFirst({
    where: { id: teamId, deletedAt: null },
    include: {
      members: { include: { user: { select: { id: true, username: true, displayName: true, role: true } } }, orderBy: { createdAt: "asc" } },
      _count: { select: { websites: true, links: true, pixels: true, boards: true, members: true } },
    },
  });
  if (!team) return null;
  const role = viewerRole === "admin" ? "team-owner" : await teamRoleOf(viewerId, teamId);
  const canSeeCode = viewerRole === "admin" || teamRank(role) >= 3;
  return {
    id: team.id, name: team.name, logoUrl: team.logoUrl,
    accessCode: canSeeCode ? team.accessCode : null,
    twoFactorRequired: team.twoFactorRequired,
    createdAt: team.createdAt, updatedAt: team.updatedAt,
    role,
    memberCount: team._count.members,
    websiteCount: team._count.websites,
    linkCount: team._count.links,
    pixelCount: team._count.pixels,
    boardCount: team._count.boards,
    members: team.members.map((m) => ({
      userId: m.userId, username: m.user.username, displayName: m.user.displayName,
      role: m.role, createdAt: m.createdAt,
    })),
    owner: team.members.find((m) => m.role === "team-owner")?.user.username || null,
  };
}

export async function requireTeamMember(user: { id: string; role: string }, teamId: string) {
  const team = await prisma.team.findFirst({ where: { id: teamId, deletedAt: null } });
  if (!team) throw notFound("Team not found");
  const role = user.role === "admin" ? "team-owner" : await teamRoleOf(user.id, teamId);
  if (!role) throw notFound("Team not found");
  return { team, role };
}

export async function requireTeamRank(
  user: { id: string; role: string }, teamId: string, minRank: number, message: string,
) {
  const { team, role } = await requireTeamMember(user, teamId);
  if (teamRank(role) < minRank) throw forbidden(message);
  return { team, role };
}
