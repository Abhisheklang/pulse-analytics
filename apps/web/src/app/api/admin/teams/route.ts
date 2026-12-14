import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { requireAdminUser } from "@/server/auth";
import { errorResponse } from "@/server/errors";

export async function GET(req: Request) {
  try {
    await requireAdminUser(req);
    const teams = await prisma.team.findMany({
      take: 1000,
      where: { deletedAt: null }, orderBy: { createdAt: "asc" },
      include: {
        members: { include: { user: { select: { username: true } } } },
        _count: { select: { websites: true } },
      },
    });
    return NextResponse.json(teams.map((team) => ({
      id: team.id, name: team.name,
      twoFactorRequired: team.twoFactorRequired,
      memberCount: team.members.length,
      websiteCount: team._count.websites,
      owner: team.members.find((member) => member.role === "team-owner")?.user.username || null,
      createdAt: team.createdAt.toISOString(),
    })));
  } catch (error) { return errorResponse(error); }
}
