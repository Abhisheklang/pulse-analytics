import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { rangeFromQuery } from "@/server/wave5";

export const GET = websiteRoute(async ({ websiteId, query }) => {
  const { start, end } = rangeFromQuery(query);
  const width = query.get("width") || "desktop";
  const viewport = width === "mobile" ? { lt: 640 }
    : width === "tablet" ? { gte: 640, lt: 1024 } : { gte: 1024 };
  const base = { websiteId, createdAt: { gte: start, lte: end } };
  const pageRows = await prisma.heatmapEvent.groupBy({
    by: ["urlPath", "eventType"], where: base, _count: { _all: true },
  });
  const pagesMap = new Map<string, { path: string; clicks: number; scrolls: number }>();
  for (const row of pageRows) {
    const entry = pagesMap.get(row.urlPath) || { path: row.urlPath, clicks: 0, scrolls: 0 };
    if (row.eventType === 1) entry.clicks = row._count._all; else entry.scrolls = row._count._all;
    pagesMap.set(row.urlPath, entry);
  }
  const pages = [...pagesMap.values()].sort((a, b) => b.clicks + b.scrolls - (a.clicks + a.scrolls));
  const path = query.get("path") || pages[0]?.path || "";
  const [clickRows, scrollRows] = path ? await Promise.all([
    prisma.heatmapEvent.findMany({
      where: { ...base, urlPath: path, eventType: 1, viewportWidth: viewport },
      select: { x: true, y: true, pageWidth: true, pageHeight: true },
      take: 5000,
    }),
    prisma.heatmapEvent.findMany({
      where: { ...base, urlPath: path, eventType: 2, viewportWidth: viewport },
      select: { scrollPct: true },
      take: 5000,
    }),
  ]) : [[], []];
  // Clicks are returned as shares of the page size so the overlay lines up
  // at any frame width.
  const clicks = clickRows
    .filter((r) => r.x !== null && r.y !== null && r.pageWidth && r.pageHeight)
    .map((r) => ({
      xPct: Math.min(100, Math.max(0, (r.x! / r.pageWidth!) * 100)),
      yPct: Math.min(100, Math.max(0, (r.y! / r.pageHeight!) * 100)),
    }));
  const bands = Array.from({ length: 10 }, (_, i) => ({
    from: i * 10, to: i * 10 + 10,
    visitors: scrollRows.filter((r) => (r.scrollPct ?? 0) >= i * 10 + 10).length,
  }));
  const scrollTotal = scrollRows.length;
  const avgScroll = scrollTotal
    ? Math.round(scrollRows.reduce((a, r) => a + (r.scrollPct ?? 0), 0) / scrollTotal) : 0;
  return {
    pages, path, width,
    clicks, clickCount: clicks.length,
    scroll: { bands, total: scrollTotal, avgScroll },
  };
}, { share: false });
