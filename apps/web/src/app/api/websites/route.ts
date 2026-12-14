import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { accessibleWhere, canCreateInTeam, requireUser } from "@/server/auth";
import { ApiError, errorResponse, forbidden, readJson } from "@/server/errors";

export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    const params = new URL(req.url).searchParams;
    const search = params.get("search") || "";
    const teamId = params.get("teamId");
    const websites = await prisma.website.findMany({
      take: 1000,
      where: {
        deletedAt: null,
        ...(await accessibleWhere(user)),
        ...(teamId ? { teamId } : {}),
        ...(search ? { OR: [{ name: { contains: search, mode: "insensitive" as const } }, { domain: { contains: search, mode: "insensitive" as const } }] } : {}),
      },
      orderBy: { createdAt: "asc" },
    });
    // A team filter the caller cannot see simply returns nothing, because the
    // accessible filter above already limits rows to own and member teams.
    return NextResponse.json(websites);
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    if (user.role === "view-only") throw forbidden("View-only accounts cannot create websites");
    const body = z.object({
      name: z.string().min(1).max(100),
      domain: z.string().max(255).optional(),
      teamId: z.string().uuid().nullable().optional(),
    }).parse(await readJson(req));
    if (body.teamId && !(await canCreateInTeam(user, body.teamId))) {
      throw forbidden("You cannot create websites in that team");
    }
    const website = await prisma.website.create({
      data: {
        name: body.name.trim(), domain: body.domain?.trim() || null,
        userId: body.teamId ? null : user.id, teamId: body.teamId || null,
        createdBy: user.id,
      },
    });
    return NextResponse.json(website);
  } catch (error) {
    if (error instanceof z.ZodError) return errorResponse(new ApiError(400, "bad-request", "A website name is required"));
    return errorResponse(error);
  }
}
