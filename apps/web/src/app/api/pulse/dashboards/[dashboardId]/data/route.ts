import { NextResponse } from "next/server";
import { requireUser } from "@/server/auth";
import { errorResponse } from "@/server/errors";
import { dashboardData } from "@/server/pulse";

export async function GET(req: Request, ctx: { params: Promise<{ dashboardId: string }> }) {
  try {
    const user = await requireUser(req);
    const { dashboardId } = await ctx.params;
    return NextResponse.json(
      await dashboardData(user, dashboardId, new URL(req.url).searchParams));
  } catch (error) { return errorResponse(error); }
}
