import { prisma } from "@/server/db";
import { recordTrackedHit } from "@/server/entities";
type Ctx = { params: Promise<{ slug: string }> };

const GIF = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64",
);

// Tracking pixel: record the load and return a 1x1 transparent image.
export async function GET(req: Request, ctx: Ctx) {
  const { slug } = await ctx.params;
  const pixel = await prisma.pixel.findFirst({ where: { slug, deletedAt: null } });
  if (!pixel) return new Response("Pixel not found", { status: 404 });
  await recordTrackedHit(req, "pixel", pixel).catch((error) => console.error(error));
  return new Response(GIF, {
    headers: {
      "content-type": "image/gif",
      "cache-control": "no-store, no-cache, must-revalidate, private",
      pragma: "no-cache",
      expires: "0",
    },
  });
}
