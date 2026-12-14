import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { rangeFromQuery, replayConfigOf } from "@/server/wave5";

export const GET = websiteRoute(async ({ websiteId, website, query }) => {
  const { start, end } = rangeFromQuery(query);
  const search = (query.get("search") || "").toLowerCase();
  const minDuration = Number(query.get("minDuration")) || 0;
  const page = Math.max(1, Number(query.get("page")) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(query.get("pageSize")) || 20));
  const chunks = await prisma.sessionReplay.findMany({
    where: { websiteId, startedAt: { gte: start, lte: end } },
    orderBy: { startedAt: "desc" },
    select: {
      visitId: true, sessionId: true, eventCount: true,
      startedAt: true, endedAt: true, urlPath: true, events: true,
    },
    take: 2000,
  });
  const byVisit = new Map<string, typeof chunks>();
  for (const chunk of chunks) {
    const list = byVisit.get(chunk.visitId) || [];
    list.push(chunk);
    byVisit.set(chunk.visitId, list);
  }
  const sessionIds = [...new Set(chunks.map((c) => c.sessionId))];
  const sessions = await prisma.session.findMany({
    where: { id: { in: sessionIds } },
    select: { id: true, browser: true, os: true, device: true, country: true, city: true, distinctId: true },
  });
  const sessionById = new Map(sessions.map((s) => [s.id, s]));
  const saved = await prisma.sessionReplaySaved.findMany({ where: { websiteId }, take: 500 });
  const savedByVisit = new Map(saved.map((s) => [s.visitId, s]));
  let rows = [...byVisit.entries()].map(([visitId, list]) => {
    const startedAt = new Date(Math.min(...list.map((c) => c.startedAt.getTime())));
    const endedAt = new Date(Math.max(...list.map((c) => c.endedAt.getTime())));
    const session = sessionById.get(list[0].sessionId);
    return {
      visitId, sessionId: list[0].sessionId,
      startedAt: startedAt.toISOString(), endedAt: endedAt.toISOString(),
      durationSeconds: Math.max(0, Math.round((endedAt.getTime() - startedAt.getTime()) / 1000)),
      eventCount: list.reduce((a, c) => a + c.eventCount, 0),
      pages: [...new Set(list.flatMap((c) => [
        c.urlPath,
        ...(Array.isArray(c.events)
          ? (c.events as Record<string, unknown>[]).map(
            (e) => (typeof e.path === "string" ? e.path : null))
          : []),
      ]).filter(Boolean))],
      browser: session?.browser ?? null, os: session?.os ?? null,
      device: session?.device ?? null, country: session?.country ?? null,
      city: session?.city ?? null, distinctId: session?.distinctId ?? null,
      savedName: savedByVisit.get(visitId)?.name ?? null,
    };
  }).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  if (minDuration) rows = rows.filter((r) => r.durationSeconds >= minDuration);
  if (search) {
    rows = rows.filter((r) => JSON.stringify(r).toLowerCase().includes(search));
  }
  if (query.get("saved") === "1") rows = rows.filter((r) => r.savedName);
  return {
    data: rows.slice((page - 1) * pageSize, page * pageSize),
    count: rows.length, page, pageSize,
    recorder: replayConfigOf(website),
  };
}, { share: false });
