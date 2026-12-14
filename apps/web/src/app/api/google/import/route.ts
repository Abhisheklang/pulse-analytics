import { createHash } from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getWebsiteForUser, requireUser } from "@/server/auth";
import { prisma } from "@/server/db";
import { ApiError, badRequest, errorResponse, readJson } from "@/server/errors";
import { audit } from "@/server/wave5";
import {
  fetchGa4DailyRows, googleAccessToken, loadGoogleConnection,
  mapGa4RowsToImport, saveGoogleConnection,
} from "@/server/google";

// Runs a GA4 import for one website and date range. Daily aggregates
// from the Analytics Data API are mapped into the same session and
// event rows the CSV importer writes, tagged so the whole import can be
// forgotten later. Deterministic ids make re-running a range a no-op.
// The run is recorded in the existing import log with source "ga4".
const dateShape = /^\d{4}-\d{2}-\d{2}$/;

export async function POST(req: Request) {
  try {
    const body = z.object({
      websiteId: z.string().uuid(),
      propertyId: z.string().regex(/^\d+$/).optional(),
      startDate: z.string().regex(dateShape),
      endDate: z.string().regex(dateShape),
    }).safeParse(await readJson(req));
    if (!body.success) throw badRequest("Choose a property and a date range");
    const { websiteId, startDate, endDate } = body.data;
    const start = Date.parse(`${startDate}T00:00:00.000Z`);
    const end = Date.parse(`${endDate}T00:00:00.000Z`);
    if (Number.isNaN(start) || Number.isNaN(end) || end < start) {
      throw badRequest("The end date is before the start date");
    }
    if (end - start > 366 * 86_400_000) {
      throw badRequest("Import at most one year at a time");
    }
    if (end > Date.now() + 86_400_000) throw badRequest("The end date is in the future");

    const user = await requireUser(req, { sessionOnly: true });
    const website = await getWebsiteForUser(user, websiteId, true);
    if (!website) throw new ApiError(404, "not-found", "Website not found");
    const { token, connection } = await googleAccessToken(websiteId);
    const propertyId = body.data.propertyId || connection.propertyId || "";
    if (!propertyId) throw badRequest("Choose a GA4 property first");

    const rows = await fetchGa4DailyRows({ token, propertyId, startDate, endDate });
    const mapped = mapGa4RowsToImport({
      websiteId, propertyId, hostname: website.domain, rows,
    });

    for (let i = 0; i < mapped.sessions.length; i += 1000) {
      await prisma.session.createMany({
        data: mapped.sessions.slice(i, i + 1000) as never, skipDuplicates: true,
      });
    }
    let imported = 0;
    for (let i = 0; i < mapped.events.length; i += 1000) {
      const result = await prisma.websiteEvent.createMany({
        data: mapped.events.slice(i, i + 1000) as never, skipDuplicates: true,
      });
      imported += result.count;
    }
    const duplicates = mapped.events.length - imported;
    const errors = [
      ...(mapped.skippedEvents ? [{
        row: 0,
        reason: `${mapped.skippedEvents} pageviews were over the per-import cap and were not written. Import a shorter range to include them.`,
      }] : []),
      ...(mapped.skippedSessions ? [{
        row: 0,
        reason: `${mapped.skippedSessions} sessions were over the per-import cap; their pageviews were attached to the sessions that fit.`,
      }] : []),
    ];
    const log = await prisma.pulseImportLog.create({
      data: {
        websiteId, source: "ga4",
        fileHash: createHash("sha256")
          .update(`ga4:${propertyId}:${startDate}:${endDate}`).digest("hex"),
        rowsImported: imported,
        rowsSkipped: duplicates + mapped.skippedEvents,
        errors: errors as object,
      },
    });
    if (connection.propertyId !== propertyId) {
      const current = await loadGoogleConnection(websiteId);
      if (current) await saveGoogleConnection(websiteId, { ...current, propertyId });
    }
    await audit(user, "google.import", websiteId, {
      propertyId, startDate, endDate, rowsImported: imported,
      rowsSkipped: duplicates + mapped.skippedEvents,
    });
    return NextResponse.json({
      id: log.id, propertyId, startDate, endDate,
      rowsFromGoogle: rows.length,
      pageviewsTotal: mapped.pageviewsTotal,
      sessionsTotal: mapped.sessionsTotal,
      rowsImported: imported,
      duplicates,
      skippedEvents: mapped.skippedEvents,
      errors,
    });
  } catch (error) { return errorResponse(error); }
}
