import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { recordTrackedHit } from "@/server/entities";
type Ctx = { params: Promise<{ slug: string }> };

// Tracked link: record the click, then redirect to the stored destination.
export async function GET(req: Request, ctx: Ctx) {
  const { slug } = await ctx.params;
  const link = await prisma.link.findFirst({ where: { slug, deletedAt: null } });
  if (!link || !/^https?:\/\//i.test(link.url)) {
    return new NextResponse("Link not found", { status: 404 });
  }
  await recordTrackedHit(req, "link", link).catch((error) => console.error(error));
  return NextResponse.redirect(link.url, { status: 302 });
}
