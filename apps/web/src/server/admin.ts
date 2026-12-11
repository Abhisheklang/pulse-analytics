import { prisma } from "./db";

// Shared shapes for the user and admin surfaces. Password hashes and
// two-factor secrets never leave the server.

export const USER_ROLES = ["admin", "user", "view-only"] as const;

export function adminUserShape(user: {
  id: string; username: string; role: string; displayName: string | null;
  logoUrl: string | null; twoFactorRequired: boolean;
  passwordChangeRequired: boolean; createdAt: Date; updatedAt: Date;
}, counts?: { websites: number; teams: number }) {
  return {
    id: user.id, username: user.username, role: user.role,
    displayName: user.displayName, logoUrl: user.logoUrl,
    twoFactorRequired: user.twoFactorRequired,
    passwordChangeRequired: user.passwordChangeRequired,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
    websiteCount: counts?.websites ?? 0,
    teamCount: counts?.teams ?? 0,
  };
}

export async function userCounts(userIds: string[]) {
  const [websites, teams] = await Promise.all([
    prisma.website.groupBy({
      by: ["userId"], where: { userId: { in: userIds }, deletedAt: null },
      _count: { _all: true },
    }),
    prisma.teamUser.groupBy({
      by: ["userId"], where: { userId: { in: userIds } },
      _count: { _all: true },
    }),
  ]);
  const map = new Map<string, { websites: number; teams: number }>();
  for (const id of userIds) map.set(id, { websites: 0, teams: 0 });
  for (const row of websites) {
    if (row.userId) map.get(row.userId)!.websites = row._count._all;
  }
  for (const row of teams) map.get(row.userId)!.teams = row._count._all;
  return map;
}

export async function adminCount() {
  return prisma.user.count({ where: { role: "admin", deletedAt: null } });
}
