import { NextResponse } from "next/server";
import { z } from "zod";
import { getWebsiteForUser, requireUser } from "@/server/auth";
import { prisma } from "@/server/db";
import { ApiError, badRequest, errorResponse, readJson } from "@/server/errors";
import { audit } from "@/server/wave5";
import {
  googleConfig, loadGoogleConnection, saveGoogleConnection,
} from "@/server/google";

// Connection status for the import and Search Console panels, plus
// saving the chosen GA4 property or Search Console site. Token values
// are never returned. Config-required is a normal 200 state here so the
// panel can explain it instead of showing an error.
async function authorisedWebsite(req: Request, websiteId: string, update: boolean) {
  const user = await requireUser(req, { sessionOnly: true });
  const website = await getWebsiteForUser(user, websiteId, update);
  if (!website) throw new ApiError(404, "not-found", "Website not found");
  return { user, website };
}

export async function GET(req: Request) {
  try {
    const websiteId = new URL(req.url).searchParams.get("websiteId") || "";
    await authorisedWebsite(req, websiteId, false);
    const config = googleConfig();
    const connection = config.configured
      ? await loadGoogleConnection(websiteId) : null;
    const history = await prisma.pulseImportLog.findMany({
      where: { websiteId, source: "ga4" },
      orderBy: { createdAt: "desc" }, take: 10,
    });
    const imported = await prisma.websiteEvent.count({
      where: { websiteId, tag: "imported-ga4" },
    });
    return NextResponse.json({
      configured: config.configured,
      configRequired: !config.configured,
      connected: Boolean(connection),
      email: connection?.email || null,
      connectedAt: connection?.connectedAt || null,
      propertyId: connection?.propertyId || null,
      propertyName: connection?.propertyName || null,
      searchConsoleSite: connection?.searchConsoleSite || null,
      adsCustomerId: connection?.adsCustomerId || null,
      adsDeveloperTokenSet: Boolean(config.adsDeveloperToken),
      importedEvents: imported,
      history: history.map((row) => ({
        id: row.id, rowsImported: row.rowsImported,
        rowsSkipped: row.rowsSkipped, errors: row.errors,
        createdAt: row.createdAt.toISOString(),
      })),
      note: "Universal Analytics cannot be imported: Google shut its reporting APIs down. GA4 properties only; older UA data can come in through the CSV importer.",
    });
  } catch (error) { return errorResponse(error); }
}

export async function PUT(req: Request) {
  try {
    const body = z.object({
      websiteId: z.string().uuid(),
      propertyId: z.string().regex(/^\d+$/).nullable().optional(),
      propertyName: z.string().max(200).nullable().optional(),
      searchConsoleSite: z.string().max(500).nullable().optional(),
      adsCustomerId: z.string().regex(/^\d+$/).nullable().optional(),
    }).safeParse(await readJson(req));
    if (!body.success) throw badRequest("Check the Google selection");
    const { user } = await authorisedWebsite(req, body.data.websiteId, true);
    const connection = await loadGoogleConnection(body.data.websiteId);
    if (!connection) {
      throw new ApiError(400, "not-connected", "Connect Google before choosing a property or site.");
    }
    const updated = { ...connection };
    if (body.data.propertyId !== undefined) updated.propertyId = body.data.propertyId;
    if (body.data.propertyName !== undefined) updated.propertyName = body.data.propertyName;
    if (body.data.searchConsoleSite !== undefined) {
      updated.searchConsoleSite = body.data.searchConsoleSite;
    }
    if (body.data.adsCustomerId !== undefined) {
      updated.adsCustomerId = body.data.adsCustomerId;
    }
    await saveGoogleConnection(body.data.websiteId, updated);
    await audit(user, "google.select", body.data.websiteId, {
      propertyId: updated.propertyId, searchConsoleSite: updated.searchConsoleSite,
      adsCustomerId: updated.adsCustomerId || null,
    });
    return NextResponse.json({
      propertyId: updated.propertyId, propertyName: updated.propertyName,
      searchConsoleSite: updated.searchConsoleSite,
      adsCustomerId: updated.adsCustomerId || null,
    });
  } catch (error) { return errorResponse(error); }
}
