import { z } from "zod";
import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { badRequest, notFound } from "@/server/errors";
import { audit, rangeFromQuery } from "@/server/wave5";

export const GET = websiteRoute(async ({ websiteId, params, query }) => {
  const issue = await prisma.errorIssue.findFirst({
    where: { id: params.issueId, websiteId },
  });
  if (!issue) throw notFound("Error issue not found");
  const { start, end } = rangeFromQuery(query);
  const events = await prisma.errorEvent.findMany({
    where: { websiteId, issueId: issue.id, createdAt: { gte: start, lte: end } },
    select: { createdAt: true, sessionId: true },
    orderBy: { createdAt: "asc" },
    take: 20000,
  });
  const days = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 86400000));
  const series = Array.from({ length: Math.min(days, 92) }, (_, i) => ({
    date: new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10), count: 0,
  }));
  const byDate = new Map(series.map((s) => [s.date, s]));
  for (const event of events) {
    const entry = byDate.get(event.createdAt.toISOString().slice(0, 10));
    if (entry) entry.count += 1;
  }
  const latest = await prisma.errorEvent.findFirst({
    where: { websiteId, issueId: issue.id }, orderBy: { createdAt: "desc" },
  });
  return {
    id: issue.id, title: issue.title, status: issue.status,
    firstSeenAt: issue.firstSeenAt.toISOString(),
    lastSeenAt: issue.lastSeenAt.toISOString(),
    resolvedAt: issue.resolvedAt?.toISOString() ?? null,
    occurrences: events.length,
    visitors: new Set(events.map((e) => e.sessionId).filter(Boolean)).size,
    series,
    latest: latest ? {
      id: latest.id, name: latest.name, message: latest.message,
      stack: latest.stack, frames: latest.frames, tags: latest.tags,
      handled: latest.handled, urlPath: latest.urlPath,
      release: latest.release, environment: latest.environment,
      browser: latest.browser, os: latest.os, device: latest.device,
      sessionId: latest.sessionId, createdAt: latest.createdAt.toISOString(),
    } : null,
  };
}, { share: false });

export const PATCH = websiteRoute(async ({ websiteId, params, body, user }) => {
  const parsed = z.object({
    status: z.enum(["unresolved", "resolved", "ignored"]),
  }).safeParse(await body());
  if (!parsed.success) throw badRequest("Choose a status");
  const issue = await prisma.errorIssue.findFirst({
    where: { id: params.issueId, websiteId },
  });
  if (!issue) throw notFound("Error issue not found");
  const updated = await prisma.errorIssue.update({
    where: { id: issue.id },
    data: {
      status: parsed.data.status,
      resolvedAt: parsed.data.status === "resolved" ? new Date() : null,
    },
  });
  await audit(user, "error.status", websiteId, { issueId: issue.id, status: parsed.data.status });
  return { id: updated.id, status: updated.status };
}, { update: true });
