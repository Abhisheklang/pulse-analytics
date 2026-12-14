import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { notFound } from "@/server/errors";

export const GET = websiteRoute(async ({ websiteId, params }) => {
  const chunks = await prisma.sessionReplay.findMany({
      take: 10000,
    where: { websiteId, visitId: params.visitId },
    orderBy: { chunkIndex: "asc" },
  });
  if (!chunks.length) throw notFound("Replay not found");
  const events = chunks.flatMap((chunk) =>
    Array.isArray(chunk.events) ? (chunk.events as Record<string, unknown>[]) : []);
  events.sort((a, b) => Number(a.t || 0) - Number(b.t || 0));
  const startedAt = new Date(Math.min(...chunks.map((c) => c.startedAt.getTime())));
  const endedAt = new Date(Math.max(...chunks.map((c) => c.endedAt.getTime())));
  const session = await prisma.session.findUnique({
    where: { id: chunks[0].sessionId },
    select: { id: true, browser: true, os: true, device: true, screen: true, country: true, city: true, distinctId: true, language: true },
  });
  const saved = await prisma.sessionReplaySaved.findUnique({
    where: { websiteId_visitId: { websiteId, visitId: params.visitId } },
  });
  const visits = await prisma.sessionReplay.groupBy({
    by: ["visitId"], where: { websiteId }, _min: { startedAt: true },
  });
  const ordered = visits
    .sort((a, b) => (b._min.startedAt?.getTime() || 0) - (a._min.startedAt?.getTime() || 0))
    .map((v) => v.visitId);
  const index = ordered.indexOf(params.visitId);
  return {
    visitId: params.visitId, sessionId: chunks[0].sessionId, session,
    startedAt: startedAt.toISOString(), endedAt: endedAt.toISOString(),
    durationSeconds: Math.max(0, Math.round((endedAt.getTime() - startedAt.getTime()) / 1000)),
    pages: [...new Set([
      ...chunks.map((c) => c.urlPath),
      ...events.map((e) => (typeof e.path === "string" ? e.path : null)),
    ].filter(Boolean))],
    savedName: saved?.name ?? null,
    previousVisitId: index > 0 ? ordered[index - 1] : null,
    nextVisitId: index >= 0 && index < ordered.length - 1 ? ordered[index + 1] : null,
    events,
  };
}, { share: false });
