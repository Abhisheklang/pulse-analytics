import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
export const GET = websiteRoute(async ({ websiteId }) => {
  const rows = await prisma.$queryRawUnsafe<{ visitors: bigint }[]>(
    `SELECT COUNT(DISTINCT session_id)::bigint AS visitors FROM website_event
     WHERE website_id = $1::uuid AND created_at >= NOW() - INTERVAL '5 minutes'`, websiteId);
  return { visitors: Number(rows[0].visitors) };
});
