import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { accessibleWhere, canCreateInTeam, requireUser } from "@/server/auth";
import { ApiError, errorResponse, forbidden, readJson } from "@/server/errors";
import { uniqueSlug } from "@/server/entities";

export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    const params = new URL(req.url).searchParams;
    const search = params.get("search") || "";
    const teamId = params.get("teamId");
    const rows = await prisma.pixel.findMany({
      take: 1000,
      where: {
        deletedAt: null,
        ...(await accessibleWhere(user)),
        ...(teamId ? { teamId } : {}),
        ...(search ? { name: { contains: search, mode: "insensitive" as const } } : {}),
      },
      orderBy: { createdAt: "asc" },
    });
    return NextResponse.json(rows);
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    if (user.role === "view-only") throw forbidden("View-only accounts cannot create pixels");
    const body = z.object({
      name: z.string().min(1).max(100),
      
      slug: z.string().min(3).max(60).optional(),
      teamId: z.string().uuid().nullable().optional(),
    }).parse(await readJson(req));
    if (body.teamId && !(await canCreateInTeam(user, body.teamId))) {
      throw forbidden("You cannot create pixels in that team");
    }
    const row = await prisma.pixel.create({
      data: {
        name: body.name.trim(), 
        slug: await uniqueSlug("pixel", body.slug),
        userId: body.teamId ? null : user.id, teamId: body.teamId || null,
        createdBy: user.id,
      },
    });
    return NextResponse.json(row);
  } catch (error) {
    if (error instanceof z.ZodError) return errorResponse(new ApiError(400, "bad-request", "Check the pixel name and slug"));
    return errorResponse(error);
  }
}
