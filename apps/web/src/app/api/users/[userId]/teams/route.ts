import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { errorResponse, forbidden, notFound } from "@/server/errors";
type Ctx = { params: Promise<{ userId: string }> };
export async function GET(req: Request, ctx: Ctx) {
  try {
    const caller = await requireUser(req, { sessionOnly: true });
    const { userId } = await ctx.params;
    if (caller.role !== "admin" && caller.id !== userId) throw forbidden("This area is for admins");
    const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null } });
    if (!user) throw notFound("User not found");
    const rows = await prisma.teamUser.findMany({
      take: 1000,
      where: { userId, team: { deletedAt: null } },
      include: { team: { select: { id: true, name: true, twoFactorRequired: true, createdAt: true } } },
      orderBy: { createdAt: "asc" },
    });
    return NextResponse.json(rows.map((row) => ({
      teamId: row.team.id, name: row.team.name, role: row.role,
      twoFactorRequired: row.team.twoFactorRequired,
      joinedAt: row.createdAt.toISOString(),
    })));
  } catch (error) { return errorResponse(error); }
}
