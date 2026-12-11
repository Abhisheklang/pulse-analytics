import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { rangeFromQuery } from "@/server/wave5";

export const GET = websiteRoute(async ({ websiteId, query }) => {
  const { start, end } = rangeFromQuery(query);
  const status = query.get("status") || "";
  const search = (query.get("search") || "").toLowerCase();
  const page = Math.max(1, Number(query.get("page")) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(query.get("pageSize")) || 20));
  const issues = await prisma.errorIssue.findMany({
    where: {
      websiteId,
      ...(status && ["unresolved", "resolved", "ignored"].includes(status) ? { status } : {}),
      lastSeenAt: { gte: start, lte: end },
    },
    orderBy: { lastSeenAt: "desc" },
    take: 500,
  });
  const counts = await prisma.errorEvent.groupBy({
    by: ["issueId"],
    where: { websiteId, createdAt: { gte: start, lte: end } },
    _count: { _all: true },
  });
  const countByIssue = new Map(counts.map((c) => [c.issueId, c._count._all]));
  const sessionRows = await prisma.errorEvent.findMany({
    where: { websiteId, createdAt: { gte: start, lte: end }, sessionId: { not: null } },
    select: { issueId: true, sessionId: true },
    distinct: ["issueId", "sessionId"],
    take: 10000,
  });
  const usersByIssue = new Map<string, number>();
  for (const row of sessionRows) usersByIssue.set(row.issueId, (usersByIssue.get(row.issueId) || 0) + 1);
  let rows = issues.map((issue) => ({
    id: issue.id, title: issue.title, status: issue.status,
    firstSeenAt: issue.firstSeenAt.toISOString(),
    lastSeenAt: issue.lastSeenAt.toISOString(),
    occurrences: countByIssue.get(issue.id) || 0,
    visitors: usersByIssue.get(issue.id) || 0,
  })).filter((row) => row.occurrences > 0);
  if (search) rows = rows.filter((r) => r.title.toLowerCase().includes(search));
  rows.sort((a, b) => b.occurrences - a.occurrences);
  return {
    data: rows.slice((page - 1) * pageSize, page * pageSize),
    count: rows.length, page, pageSize,
  };
}, { share: false });
