import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, params }) => {
  const chunks = await prisma.sessionReplay.findMany({
      take: 1000,
    where: { websiteId, sessionId: params.sessionId },
    orderBy: { startedAt: "desc" },
    select: { visitId: true, eventCount: true, startedAt: true, endedAt: true, urlPath: true },
  });
  const byVisit = new Map<string, typeof chunks>();
  for (const chunk of chunks) {
    const list = byVisit.get(chunk.visitId) || [];
    list.push(chunk);
    byVisit.set(chunk.visitId, list);
  }
  return [...byVisit.entries()].map(([visitId, list]) => {
    const startedAt = new Date(Math.min(...list.map((c) => c.startedAt.getTime())));
    const endedAt = new Date(Math.max(...list.map((c) => c.endedAt.getTime())));
    return {
      visitId, startedAt: startedAt.toISOString(),
      durationSeconds: Math.max(0, Math.round((endedAt.getTime() - startedAt.getTime()) / 1000)),
      eventCount: list.reduce((a, c) => a + c.eventCount, 0),
      pages: [...new Set(list.map((c) => c.urlPath).filter(Boolean))],
    };
  });
}, { share: false });
