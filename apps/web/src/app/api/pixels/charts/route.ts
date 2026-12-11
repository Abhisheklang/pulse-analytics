import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { accessibleWhere, canViewEntity, getAuthUser, shareCanViewEntity } from "@/server/auth";
import { errorResponse, notFound, unauthorized } from "@/server/errors";
import { trackedAnalytics, trackedCharts } from "@/server/entities";

// Without an id: daily series per pixel for list sparklines.
// With ?pixelId= : the detail bundle (stats, series, breakdowns) for one
// pixel, honouring the shared date range parameters.
export async function GET(req: Request) {
  try {
    const params = new URL(req.url).searchParams;
    const id = params.get("pixelId");
    const signedIn = await getAuthUser(req);
    const user = signedIn?.authScope === "setup" ? null : signedIn;
    if (id) {
      const row = await prisma.pixel.findFirst({ where: { id, deletedAt: null } });
      const allowed = row && ((user && !user.passwordChangeRequired && await canViewEntity(user, row))
        || await shareCanViewEntity(req, "pixel", id));
      if (!user && !allowed) throw unauthorized();
      if (!row || !allowed) throw notFound("Pixel not found");
      return NextResponse.json(await trackedAnalytics("pixel", id, params));
    }
    if (!user || user.passwordChangeRequired) throw unauthorized();
    const teamId = params.get("teamId");
    const rows = await prisma.pixel.findMany({
      where: {
        deletedAt: null, ...(await accessibleWhere(user)),
        ...(teamId ? { teamId } : {}),
      },
      select: { id: true },
    });
    return NextResponse.json(await trackedCharts("pixel", rows.map((r) => r.id)));
  } catch (error) { return errorResponse(error); }
}
