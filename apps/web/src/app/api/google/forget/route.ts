import { NextResponse } from "next/server";
import { z } from "zod";
import { getWebsiteForUser, requireUser } from "@/server/auth";
import { prisma } from "@/server/db";
import { ApiError, badRequest, errorResponse, readJson } from "@/server/errors";
import { audit } from "@/server/wave5";
import { GA4_IMPORT_TAG, GA4_SESSION_PREFIX } from "@/server/google";

// Forgets the GA4 import for one website: every event written by the
// GA4 importer and the sessions it created. CSV imports and collected
// data are untouched. The Google connection itself stays; disconnect
// is the separate action for that.
export async function POST(req: Request) {
  try {
    const body = z.object({ websiteId: z.string().uuid() })
      .safeParse(await readJson(req));
    if (!body.success) throw badRequest("A website is required");
    const user = await requireUser(req, { sessionOnly: true });
    const website = await getWebsiteForUser(user, body.data.websiteId, true);
    if (!website) throw new ApiError(404, "not-found", "Website not found");
    const events = await prisma.websiteEvent.deleteMany({
      where: { websiteId: body.data.websiteId, tag: GA4_IMPORT_TAG },
    });
    const sessions = await prisma.session.deleteMany({
      where: {
        websiteId: body.data.websiteId,
        distinctId: { startsWith: GA4_SESSION_PREFIX },
      },
    });
    await audit(user, "google.forget-import", body.data.websiteId, {
      eventsDeleted: events.count, sessionsDeleted: sessions.count,
    });
    return NextResponse.json({
      eventsDeleted: events.count, sessionsDeleted: sessions.count,
    });
  } catch (error) { return errorResponse(error); }
}
