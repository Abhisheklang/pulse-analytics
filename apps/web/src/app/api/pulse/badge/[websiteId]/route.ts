import { badgeData, badgeSvg } from "@/server/pulse";

export async function GET(req: Request, ctx: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = await ctx.params;
  const token = new URL(req.url).searchParams.get("token");
  const data = await badgeData(websiteId, token)
    .catch((error) => { console.error("Badge data failed", error); return null; });
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(badgeSvg(data.website.name, data.visitorsToday), {
    headers: {
      "content-type": "image/svg+xml",
      "cache-control": "no-store",
    },
  });
}
