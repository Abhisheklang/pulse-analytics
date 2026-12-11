import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { getAuthUser, getWebsiteForUser, requireUser, shareCanViewWebsite } from "@/server/auth";
import { ApiError, errorResponse, notFound, readJson, unauthorized } from "@/server/errors";
type Ctx = { params: Promise<{ websiteId: string }> };
export async function GET(req: Request, ctx: Ctx) {
  try {
    const { websiteId } = await ctx.params;
    const signedIn = await getAuthUser(req);
    const user = signedIn?.authScope === "setup" ? null : signedIn;
    let website = user && !user.passwordChangeRequired
      ? await getWebsiteForUser(user, websiteId) : null;
    if (!website && await shareCanViewWebsite(req, websiteId)) {
      website = await prisma.website.findFirst({ where: { id: websiteId, deletedAt: null } });
    }
    if (!user && !website) throw unauthorized();
    if (!website) throw notFound("Website not found");
    return NextResponse.json(website);
  } catch (error) { return errorResponse(error); }
}
export async function POST(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req);
    const { websiteId } = await ctx.params;
    const website = await getWebsiteForUser(user, websiteId, true);
    if (!website) throw notFound("Website not found");
    const body = z.object({
      name: z.string().min(1).max(100).optional(),
      domain: z.string().max(255).nullable().optional(),
      recorderEnabled: z.boolean().optional(),
      replayConfig: z.object({
        replay: z.boolean().optional(), heatmaps: z.boolean().optional(),
        sampleRate: z.number().min(0).max(1).optional(),
        masking: z.enum(["moderate", "strict"]).optional(),
      }).optional(),
    }).parse(await readJson(req));
    const updated = await prisma.website.update({ where: { id: websiteId }, data: body });
    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof z.ZodError) return errorResponse(new ApiError(400, "bad-request", "Invalid website details"));
    return errorResponse(error);
  }
}
export async function DELETE(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req);
    const { websiteId } = await ctx.params;
    const website = await getWebsiteForUser(user, websiteId, true);
    if (!website) throw notFound("Website not found");
    await prisma.website.update({ where: { id: websiteId }, data: { deletedAt: new Date() } });
    return NextResponse.json({ ok: true });
  } catch (error) { return errorResponse(error); }
}
