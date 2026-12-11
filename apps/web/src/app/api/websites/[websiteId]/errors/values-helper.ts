import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { rangeFromQuery } from "@/server/wave5";

const FIELDS: Record<string, string> = {
  browser: "browser", os: "os", device: "device", path: "urlPath",
  release: "release", environment: "environment", name: "name",
};

export function valuesHandler(issueScoped: boolean) {
  return websiteRoute(async ({ websiteId, params, query }) => {
    const { start, end } = rangeFromQuery(query);
    const field = FIELDS[query.get("type") || "browser"] || "browser";
    const rows = await prisma.errorEvent.groupBy({
      by: [field as "browser"],
      where: {
        websiteId, createdAt: { gte: start, lte: end },
        ...(issueScoped ? { issueId: params.issueId } : {}),
      },
      _count: { _all: true },
      orderBy: { _count: { id: "desc" } },
      take: 20,
    });
    return rows.map((row) => ({
      value: (row as unknown as Record<string, string | null>)[field] || "Unknown",
      count: row._count._all,
    }));
  }, { share: false });
}
