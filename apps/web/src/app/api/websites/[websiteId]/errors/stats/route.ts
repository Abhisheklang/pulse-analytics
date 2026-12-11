import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { rangeFromQuery } from "@/server/wave5";

export const GET = websiteRoute(async ({ websiteId, query }) => {
  const { start, end } = rangeFromQuery(query);
  const events = await prisma.errorEvent.findMany({
    where: { websiteId, createdAt: { gte: start, lte: end } },
    select: { createdAt: true, issueId: true, sessionId: true, handled: true },
    orderBy: { createdAt: "asc" },
    take: 20000,
  });
  const days = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 86400000));
  const series = Array.from({ length: Math.min(days, 92) }, (_, i) => {
    const day = new Date(start.getTime() + i * 86400000);
    return { date: day.toISOString().slice(0, 10), count: 0 };
  });
  const byDate = new Map(series.map((s) => [s.date, s]));
  for (const event of events) {
    const entry = byDate.get(event.createdAt.toISOString().slice(0, 10));
    if (entry) entry.count += 1;
  }
  const unresolved = await prisma.errorIssue.count({
    where: { websiteId, status: "unresolved", lastSeenAt: { gte: start, lte: end } },
  });
  return {
    occurrences: events.length,
    issues: new Set(events.map((e) => e.issueId)).size,
    visitors: new Set(events.map((e) => e.sessionId).filter(Boolean)).size,
    handled: events.filter((e) => e.handled).length,
    unresolved,
    series,
  };
}, { share: false });
