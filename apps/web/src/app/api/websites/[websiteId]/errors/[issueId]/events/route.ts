import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { notFound } from "@/server/errors";
import { rangeFromQuery } from "@/server/wave5";

export const GET = websiteRoute(async ({ websiteId, params, query }) => {
  const issue = await prisma.errorIssue.findFirst({
    where: { id: params.issueId, websiteId }, select: { id: true },
  });
  if (!issue) throw notFound("Error issue not found");
  const { start, end } = rangeFromQuery(query);
  const page = Math.max(1, Number(query.get("page")) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(query.get("pageSize")) || 20));
  const where = { websiteId, issueId: issue.id, createdAt: { gte: start, lte: end } };
  const [count, rows] = await Promise.all([
    prisma.errorEvent.count({ where }),
    prisma.errorEvent.findMany({
      where, orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize, take: pageSize,
    }),
  ]);
  return {
    data: rows.map((row) => ({
      id: row.id, name: row.name, message: row.message, handled: row.handled,
      urlPath: row.urlPath, release: row.release, environment: row.environment,
      browser: row.browser, os: row.os, device: row.device,
      sessionId: row.sessionId, createdAt: row.createdAt.toISOString(),
    })),
    count, page, pageSize,
  };
}, { share: false });
