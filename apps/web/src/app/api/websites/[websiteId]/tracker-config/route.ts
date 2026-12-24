import { NextResponse } from "next/server";
import { prisma } from "../../../../../server/db";
import { CORS_HEADERS } from "../../../../../server/ingestion";

export async function OPTIONS() {
  return new NextResponse(null, { headers: CORS_HEADERS });
}

// Public tracker settings for data-remote-config tags. Only the tracker
// behaviour settings are exposed, never bot exclusions or secrets.
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ websiteId: string }> },
) {
  const { websiteId } = await params;
  const site = await prisma.website.findFirst({
    where: { id: websiteId, deletedAt: null },
    select: { id: true },
  }).catch((error) => { console.error("Tracker config website lookup failed", error); return null; });
  if (!site) {
    return NextResponse.json({}, { status: 404, headers: CORS_HEADERS });
  }
  const setting = await prisma.pulseSiteSetting.findUnique({
    where: { websiteId },
    select: { trackerConfig: true },
  }).catch((error) => { console.error("Tracker config setting lookup failed", error); return null; });
  const config = (setting?.trackerConfig ?? {}) as Record<string, unknown>;
  return NextResponse.json(config, {
    headers: { ...CORS_HEADERS, "cache-control": "public, max-age=60" },
  });
}
