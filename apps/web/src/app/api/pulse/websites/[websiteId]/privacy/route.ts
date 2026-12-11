import { z } from "zod";
import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { badRequest } from "@/server/errors";
import { audit } from "@/server/wave5";

async function settings(websiteId: string) {
  const row = await prisma.pulseSiteSetting.upsert({
    where: { websiteId }, create: { websiteId }, update: {},
  });
  const [events, sessions, replays, heatmap, errors] = await Promise.all([
    prisma.websiteEvent.count({ where: { websiteId } }),
    prisma.session.count({ where: { websiteId } }),
    prisma.sessionReplay.count({ where: { websiteId } }),
    prisma.heatmapEvent.count({ where: { websiteId } }),
    prisma.errorEvent.count({ where: { websiteId } }),
  ]);
  const oldest = await prisma.websiteEvent.findFirst({
    where: { websiteId }, orderBy: { createdAt: "asc" }, select: { createdAt: true },
  });
  const cutoff = row.retentionDays
    ? new Date(Date.now() - row.retentionDays * 86400000) : null;
  const [wouldDelete, scheduler, lastCleanup] = await Promise.all([
    cutoff ? prisma.websiteEvent.count({
      where: { websiteId, createdAt: { lt: cutoff } },
    }) : Promise.resolve(0),
    prisma.pulseSchedulerState.findUnique({ where: { job: "retention" } }),
    prisma.pulseAuditLog.findFirst({
      where: { websiteId, action: "privacy.cleanup" },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  return {
    retentionDays: row.retentionDays,
    retentionAutoDelete: row.retentionAutoDelete,
    cutoffAt: cutoff?.toISOString() ?? null,
    wouldDeleteEvents: wouldDelete,
    nextAutoCleanupAt: row.retentionDays && row.retentionAutoDelete
      ? scheduler?.nextDueAt?.toISOString() ?? null : null,
    lastCleanupAt: lastCleanup?.createdAt.toISOString() ?? null,
    revenueCurrency: row.revenueCurrency,
    counts: { events, sessions, replayChunks: replays, heatmapEvents: heatmap, errorEvents: errors },
    oldestEventAt: oldest?.createdAt.toISOString() ?? null,
  };
}

export const GET = websiteRoute(async ({ websiteId }) => settings(websiteId), { update: true });

export const PUT = websiteRoute(async ({ websiteId, body, user }) => {
  const parsed = z.object({
    retentionDays: z.number().int().min(0).max(3650),
    retentionAutoDelete: z.boolean().optional(),
  }).safeParse(await body());
  if (!parsed.success) throw badRequest("Retention must be a whole number of days");
  const current = await prisma.pulseSiteSetting.findUnique({ where: { websiteId } });
  const autoDelete = parsed.data.retentionAutoDelete
    ?? current?.retentionAutoDelete ?? true;
  await prisma.pulseSiteSetting.upsert({
    where: { websiteId },
    create: {
      websiteId, retentionDays: parsed.data.retentionDays,
      retentionAutoDelete: autoDelete,
    },
    update: {
      retentionDays: parsed.data.retentionDays,
      retentionAutoDelete: autoDelete,
    },
  });
  await audit(user, "privacy.retention", websiteId, {
    retentionDays: parsed.data.retentionDays, retentionAutoDelete: autoDelete,
  });
  return settings(websiteId);
}, { update: true });
