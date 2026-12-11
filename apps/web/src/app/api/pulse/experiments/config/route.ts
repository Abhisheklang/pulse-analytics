import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { CORS_HEADERS } from "@/server/ingestion";
import { parseVariants } from "@/server/pulse";

// Public config for the A/B script: running experiments and variant
// weights for one website. Nothing else about the site is exposed.
export async function GET(req: Request) {
  const websiteId = new URL(req.url).searchParams.get("websiteId") || "";
  if (!/^[0-9a-f-]{36}$/i.test(websiteId)) {
    return NextResponse.json({ experiments: [] }, { headers: CORS_HEADERS });
  }
  const rows = await prisma.pulseExperiment.findMany({
    where: { websiteId, status: "running", website: { deletedAt: null } },
    orderBy: { createdAt: "asc" },
  });
  return NextResponse.json({
    experiments: rows.map((row) => ({
      key: row.key,
      conversionEvent: row.conversionEvent,
      variants: parseVariants(row.variants),
    })),
  }, { headers: CORS_HEADERS });
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
