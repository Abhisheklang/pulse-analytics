import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { CORS_HEADERS } from "@/server/ingestion";
import { errorResponse, notFound } from "@/server/errors";
type Ctx = { params: Promise<{ websiteId: string }> };
export async function OPTIONS() { return new NextResponse(null, { status: 204, headers: CORS_HEADERS }); }
export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { websiteId } = await ctx.params;
    const website = await prisma.website.findFirst({ where: { id: websiteId, deletedAt: null } });
    if (!website) throw notFound("Website not found");
    const config = (website.replayConfig || {}) as Record<string, unknown>;
    return NextResponse.json({
      enabled: website.recorderEnabled,
      sampleRate: typeof config.sampleRate === "number" ? config.sampleRate : 0.15,
      masking: typeof config.masking === "string" ? config.masking : "moderate",
    }, { headers: CORS_HEADERS });
  } catch (error) { return errorResponse(error); }
}
