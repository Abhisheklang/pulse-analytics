import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { ApiError, errorResponse, readJson } from "@/server/errors";
import { parseBoardParameters } from "@/server/entities";

// The caller's home dashboard: one saved widget layout per user.
export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    const row = await prisma.pulseDashboard.findUnique({ where: { userId: user.id } });
    return NextResponse.json(row || {
      id: null, userId: user.id, name: "Dashboard", layout: { rows: [] },
    });
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    const body = z.object({
      name: z.string().min(1).max(100).optional(),
      layout: z.unknown().optional(),
      parameters: z.unknown().optional(),
    }).parse(await readJson(req));
    const layout = parseBoardParameters(body.layout ?? body.parameters ?? { rows: [] });
    const row = await prisma.pulseDashboard.upsert({
      where: { userId: user.id },
      create: { userId: user.id, name: body.name?.trim() || "Dashboard", layout: layout as object },
      update: {
        layout: layout as object,
        ...(body.name !== undefined ? { name: body.name.trim() } : {}),
      },
    });
    return NextResponse.json(row);
  } catch (error) {
    if (error instanceof z.ZodError) return errorResponse(new ApiError(400, "bad-request", "Invalid dashboard layout"));
    return errorResponse(error);
  }
}
