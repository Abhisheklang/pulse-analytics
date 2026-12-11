import { NextResponse } from "next/server";
import { errorResponse, readJson } from "@/server/errors";
import { acceptDeployAnnotation } from "@/server/batch2";

// Authenticated by the per-website deploy token in the Authorization
// header. No session or share token is accepted here.
export async function POST(
  req: Request, ctx: { params: Promise<{ websiteId: string }> },
) {
  try {
    const { websiteId } = await ctx.params;
    const body = await readJson(req) as Record<string, unknown>;
    return NextResponse.json(await acceptDeployAnnotation(websiteId, req, body));
  } catch (error) {
    return errorResponse(error);
  }
}
