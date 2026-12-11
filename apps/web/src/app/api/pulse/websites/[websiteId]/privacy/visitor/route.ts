import { z } from "zod";
import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { badRequest, notFound } from "@/server/errors";
import { audit } from "@/server/wave5";

async function findSessions(websiteId: string, distinctId?: string, sessionId?: string) {
  if (sessionId) {
    return prisma.session.findMany({ where: { id: sessionId, websiteId } });
  }
  if (distinctId) {
    const linked = await prisma.sessionLink.findMany({
      where: { websiteId, distinctId }, select: { sessionId: true },
    });
    return prisma.session.findMany({
      where: {
        websiteId,
        OR: [{ distinctId }, { id: { in: linked.map((l) => l.sessionId) } }],
      },
    });
  }
  throw badRequest("Give a distinct ID or a session ID");
}

// Visitor lookup: what is stored for one person, before deciding to erase.
export const POST = websiteRoute(async ({ websiteId, body }) => {
  const parsed = z.object({
    distinctId: z.string().trim().max(200).optional(),
    sessionId: z.string().uuid().optional(),
  }).safeParse(await body());
  if (!parsed.success) throw badRequest("Give a distinct ID or a session ID");
  const sessions = await findSessions(websiteId, parsed.data.distinctId, parsed.data.sessionId);
  if (!sessions.length) throw notFound("No visitor found for that ID");
  const ids = sessions.map((s) => s.id);
  const [events, properties, replays, errors] = await Promise.all([
    prisma.websiteEvent.count({ where: { websiteId, sessionId: { in: ids } } }),
    prisma.sessionData.findMany({ where: { websiteId, sessionId: { in: ids } } }),
    prisma.sessionReplay.count({ where: { websiteId, sessionId: { in: ids } } }),
    prisma.errorEvent.count({ where: { websiteId, sessionId: { in: ids } } }),
  ]);
  return {
    sessions: sessions.map((s) => ({
      id: s.id, distinctId: s.distinctId, browser: s.browser, os: s.os,
      device: s.device, country: s.country, city: s.city,
      createdAt: s.createdAt.toISOString(),
    })),
    events, replayChunks: replays, errorEvents: errors,
    properties: properties.map((p) => ({
      key: p.dataKey,
      value: p.stringValue ?? p.numberValue ?? p.dateValue?.toISOString() ?? null,
    })),
  };
}, { update: true });

// The same lookup by query string, for API clients.
export const GET = websiteRoute(async ({ websiteId, query }) => {
  const distinctId = query.get("distinctId") || undefined;
  const sessionId = query.get("sessionId") || undefined;
  if (sessionId && !z.string().uuid().safeParse(sessionId).success) {
    throw badRequest("Give a distinct ID or a session ID");
  }
  const sessions = await findSessions(websiteId, distinctId, sessionId);
  if (!sessions.length) throw notFound("No visitor found for that ID");
  const ids = sessions.map((row) => row.id);
  const [events, properties, replays, errors] = await Promise.all([
    prisma.websiteEvent.count({ where: { websiteId, sessionId: { in: ids } } }),
    prisma.sessionData.findMany({ where: { websiteId, sessionId: { in: ids } } }),
    prisma.sessionReplay.count({ where: { websiteId, sessionId: { in: ids } } }),
    prisma.errorEvent.count({ where: { websiteId, sessionId: { in: ids } } }),
  ]);
  return {
    sessions: sessions.map((row) => ({
      id: row.id, distinctId: row.distinctId, browser: row.browser, os: row.os,
      device: row.device, country: row.country, city: row.city,
      createdAt: row.createdAt.toISOString(),
    })),
    events, replayChunks: replays, errorEvents: errors,
    properties: properties.map((prop) => ({
      key: prop.dataKey,
      value: prop.stringValue ?? prop.numberValue ?? prop.dateValue?.toISOString() ?? null,
    })),
  };
}, { update: true });

// Erasure by query string, for API clients. The screen uses the erase
// route below this one; both remove the same rows and write the audit log.
export const DELETE = websiteRoute(async ({ websiteId, query, user }) => {
  const distinctId = query.get("distinctId") || undefined;
  const sessionId = query.get("sessionId") || undefined;
  if (sessionId && !z.string().uuid().safeParse(sessionId).success) {
    throw badRequest("Give a distinct ID or a session ID");
  }
  const sessions = await findSessions(websiteId, distinctId, sessionId);
  if (!sessions.length) throw notFound("No visitor found for that ID");
  const ids = sessions.map((row) => row.id);
  const [replays, heatmap, errors] = await Promise.all([
    prisma.sessionReplay.deleteMany({ where: { websiteId, sessionId: { in: ids } } }),
    prisma.heatmapEvent.deleteMany({ where: { websiteId, sessionId: { in: ids } } }),
    prisma.errorEvent.deleteMany({ where: { websiteId, sessionId: { in: ids } } }),
  ]);
  const events = await prisma.websiteEvent.count({
    where: { websiteId, sessionId: { in: ids } },
  });
  await prisma.session.deleteMany({ where: { id: { in: ids }, websiteId } });
  if (distinctId) {
    await prisma.sessionLink.deleteMany({ where: { websiteId, distinctId } });
  }
  const deleted = {
    sessions: ids.length, events,
    replayChunks: replays.count, heatmapEvents: heatmap.count, errorEvents: errors.count,
  };
  await audit(user, "privacy.erase-visitor", websiteId, {
    distinctId: distinctId || null, ...deleted,
  });
  return { ok: true, deleted };
}, { update: true });
