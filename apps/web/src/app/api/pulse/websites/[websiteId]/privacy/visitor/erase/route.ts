import { z } from "zod";
import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { badRequest, notFound } from "@/server/errors";
import { audit } from "@/server/wave5";

// Visitor erasure removes the sessions and everything attached to them:
// events, properties, replays, heatmap points and error events.
export const POST = websiteRoute(async ({ websiteId, body, user }) => {
  const parsed = z.object({
    distinctId: z.string().trim().max(200).optional(),
    sessionId: z.string().uuid().optional(),
  }).safeParse(await body());
  if (!parsed.success || (!parsed.data.distinctId && !parsed.data.sessionId)) {
    throw badRequest("Give a distinct ID or a session ID");
  }
  let ids: string[] = [];
  if (parsed.data.sessionId) {
    const rows = await prisma.session.findMany({
      where: { id: parsed.data.sessionId, websiteId }, select: { id: true },
    });
    ids = rows.map((r) => r.id);
  } else {
    const linked = await prisma.sessionLink.findMany({
      where: { websiteId, distinctId: parsed.data.distinctId }, select: { sessionId: true },
    });
    const rows = await prisma.session.findMany({
      where: {
        websiteId,
        OR: [{ distinctId: parsed.data.distinctId }, { id: { in: linked.map((l) => l.sessionId) } }],
      },
      select: { id: true },
    });
    ids = rows.map((r) => r.id);
  }
  if (!ids.length) throw notFound("No visitor found for that ID");
  const [replays, heatmap, errors] = await Promise.all([
    prisma.sessionReplay.deleteMany({ where: { websiteId, sessionId: { in: ids } } }),
    prisma.heatmapEvent.deleteMany({ where: { websiteId, sessionId: { in: ids } } }),
    prisma.errorEvent.deleteMany({ where: { websiteId, sessionId: { in: ids } } }),
  ]);
  const events = await prisma.websiteEvent.count({
    where: { websiteId, sessionId: { in: ids } },
  });
  await prisma.session.deleteMany({ where: { id: { in: ids }, websiteId } });
  if (parsed.data.distinctId) {
    await prisma.sessionLink.deleteMany({
      where: { websiteId, distinctId: parsed.data.distinctId },
    });
  }
  const deleted = {
    sessions: ids.length, events,
    replayChunks: replays.count, heatmapEvents: heatmap.count, errorEvents: errors.count,
  };
  await audit(user, "privacy.erase-visitor", websiteId, {
    distinctId: parsed.data.distinctId || null, ...deleted,
  });
  return { ok: true, deleted };
}, { update: true });
