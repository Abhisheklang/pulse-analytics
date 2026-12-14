import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { requireAdminUser } from "@/server/auth";
import { errorResponse } from "@/server/errors";

export async function GET(req: Request) {
  try {
    await requireAdminUser(req);
    const sites = await prisma.website.findMany({
      take: 1000,
      where: { deletedAt: null }, orderBy: { createdAt: "asc" },
      include: {
        user: { select: { id: true, username: true } },
        team: { select: { id: true, name: true } },
      },
    });
    return NextResponse.json(sites.map((site) => ({
      id: site.id, name: site.name, domain: site.domain,
      owner: site.team
        ? { kind: "team", id: site.team.id, name: site.team.name }
        : site.user
          ? { kind: "user", id: site.user.id, name: site.user.username }
          : null,
      createdAt: site.createdAt.toISOString(),
    })));
  } catch (error) { return errorResponse(error); }
}
