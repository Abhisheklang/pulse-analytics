import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { badRequest, errorResponse, readJson } from "@/server/errors";
import { parseDashboardLayout, presentDashboard } from "@/server/pulse";

export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    const rows = await prisma.pulseCustomDashboard.findMany({
      take: 1000,
      where: { userId: user.id }, orderBy: { updatedAt: "desc" },
    });
    return NextResponse.json(rows.map(presentDashboard));
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    const body = z.object({
      name: z.string().trim().min(1).max(100),
      layout: z.unknown().optional(),
    }).safeParse(await readJson(req));
    if (!body.success) throw badRequest("Give the dashboard a name");
    const layout = parseDashboardLayout(body.data.layout ?? { columns: 2, widgets: [] });
    const row = await prisma.pulseCustomDashboard.create({
      data: { userId: user.id, name: body.data.name, layout: layout as object },
    });
    return NextResponse.json(presentDashboard(row));
  } catch (error) { return errorResponse(error); }
}
