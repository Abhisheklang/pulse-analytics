import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { accessibleWhere, requireUser } from "@/server/auth";
import { errorResponse } from "@/server/errors";
export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    const websites = await prisma.website.findMany({
      take: 1000,
      where: { deletedAt: null, ...(await accessibleWhere(user)) },
      include: { team: { select: { id: true, name: true } } },
      orderBy: { createdAt: "asc" },
    });
    return NextResponse.json(websites);
  } catch (error) { return errorResponse(error); }
}
