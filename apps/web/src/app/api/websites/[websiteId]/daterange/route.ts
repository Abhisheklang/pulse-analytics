import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
export const GET = websiteRoute(async ({ websiteId }) => {
  const agg = await prisma.websiteEvent.aggregate({
    where: { websiteId }, _min: { createdAt: true }, _max: { createdAt: true },
  });
  return { startDate: agg._min.createdAt, endDate: agg._max.createdAt };
});
