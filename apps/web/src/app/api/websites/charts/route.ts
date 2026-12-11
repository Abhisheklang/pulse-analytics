import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { accessibleWhere, requireUser } from "@/server/auth";
import { errorResponse } from "@/server/errors";
export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    const websites = await prisma.website.findMany({
      where: { deletedAt: null, ...(await accessibleWhere(user)) },
      select: { id: true },
    });
    const since = new Date(Date.now() - 30 * 86400000);
    const result: Record<string, { visitors: number; pageviews: number; series: number[] }> = {};
    for (const site of websites) {
      const rows = await prisma.$queryRawUnsafe<{ day: Date; visitors: bigint; pageviews: bigint }[]>(
        `SELECT date_trunc('day', created_at) AS day,
                COUNT(DISTINCT session_id)::bigint AS visitors,
                COUNT(*) FILTER (WHERE event_type = 1)::bigint AS pageviews
         FROM website_event WHERE website_id = $1::uuid AND created_at >= $2
         GROUP BY day ORDER BY day`, site.id, since);
      const byDay = new Map(rows.map((r) => [new Date(r.day).toDateString(), r]));
      const series: number[] = [];
      let visitors = 0; let pageviews = 0;
      for (let i = 29; i >= 0; i--) {
        const day = new Date(Date.now() - i * 86400000);
        const row = byDay.get(day.toDateString());
        series.push(row ? Number(row.visitors) : 0);
      }
      const totals = await prisma.$queryRawUnsafe<{ visitors: bigint; pageviews: bigint }[]>(
        `SELECT COUNT(DISTINCT session_id)::bigint AS visitors,
                COUNT(*) FILTER (WHERE event_type = 1)::bigint AS pageviews
         FROM website_event WHERE website_id = $1::uuid AND created_at >= $2`, site.id, since);
      visitors = Number(totals[0].visitors); pageviews = Number(totals[0].pageviews);
      result[site.id] = { visitors, pageviews, series };
    }
    return NextResponse.json(result);
  } catch (error) { return errorResponse(error); }
}
