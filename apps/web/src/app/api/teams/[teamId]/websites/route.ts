import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { errorResponse } from "@/server/errors";
import { requireTeamMember } from "@/server/teams";
type Ctx = { params: Promise<{ teamId: string }> };
export async function GET(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req);
    const { teamId } = await ctx.params;
    await requireTeamMember(user, teamId);
    const rows = await prisma.website.findMany({
      take: 1000,
      where: { teamId, deletedAt: null }, orderBy: { createdAt: "asc" },
    });
    return NextResponse.json(rows);
  } catch (error) { return errorResponse(error); }
}
