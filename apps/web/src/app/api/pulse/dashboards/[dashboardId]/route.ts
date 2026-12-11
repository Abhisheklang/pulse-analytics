import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { badRequest, errorResponse, notFound, readJson } from "@/server/errors";
import { parseDashboardLayout, presentDashboard } from "@/server/pulse";

type Ctx = { params: Promise<{ dashboardId: string }> };

async function own(req: Request, ctx: Ctx) {
  const user = await requireUser(req);
  const { dashboardId } = await ctx.params;
  const row = await prisma.pulseCustomDashboard.findFirst({
    where: { id: dashboardId, userId: user.id },
  });
  if (!row) throw notFound("Dashboard not found");
  return { user, row };
}

export async function GET(req: Request, ctx: Ctx) {
  try {
    const { row } = await own(req, ctx);
    return NextResponse.json(presentDashboard(row));
  } catch (error) { return errorResponse(error); }
}

export async function PUT(req: Request, ctx: Ctx) {
  try {
    const { row } = await own(req, ctx);
    const body = z.object({
      name: z.string().trim().min(1).max(100).optional(),
      layout: z.unknown().optional(),
    }).safeParse(await readJson(req));
    if (!body.success) throw badRequest("Check the dashboard name and layout");
    const updated = await prisma.pulseCustomDashboard.update({
      where: { id: row.id },
      data: {
        ...(body.data.name !== undefined ? { name: body.data.name } : {}),
        ...(body.data.layout !== undefined
          ? { layout: parseDashboardLayout(body.data.layout) as object } : {}),
      },
    });
    return NextResponse.json(presentDashboard(updated));
  } catch (error) { return errorResponse(error); }
}

export async function DELETE(req: Request, ctx: Ctx) {
  try {
    const { row } = await own(req, ctx);
    await prisma.pulseCustomDashboard.delete({ where: { id: row.id } });
    return NextResponse.json({ ok: true });
  } catch (error) { return errorResponse(error); }
}
