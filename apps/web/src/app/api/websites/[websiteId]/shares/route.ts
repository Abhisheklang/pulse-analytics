import { NextResponse } from "next/server";
import { getWebsiteForUser, requireUser } from "@/server/auth";
import { errorResponse, notFound, readJson } from "@/server/errors";
import { createShare, listShares } from "@/server/entities";
type Ctx = { params: Promise<{ websiteId: string }> };

export async function GET(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req);
    const { websiteId } = await ctx.params;
    const website = await getWebsiteForUser(user, websiteId, true);
    if (!website) throw notFound("Website not found");
    return NextResponse.json(await listShares(websiteId, 1));
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req);
    const { websiteId } = await ctx.params;
    const website = await getWebsiteForUser(user, websiteId, true);
    if (!website) throw notFound("Website not found");
    return NextResponse.json(await createShare(websiteId, 1, await readJson(req)));
  } catch (error) { return errorResponse(error); }
}
