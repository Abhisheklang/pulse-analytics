import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { errorResponse } from "@/server/errors";
export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    const memberships = await prisma.teamUser.findMany({
      where: { userId: user.id, team: { deletedAt: null } },
      include: { team: true }, orderBy: { createdAt: "asc" },
    });
    return NextResponse.json(memberships.map((m) => ({ ...m.team, role: m.role, accessCode: undefined })));
  } catch (error) { return errorResponse(error); }
}
