import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { getAuthUser, getShareFromRequest, getWebsiteForUser, SHARE_TYPES, shareCanViewWebsite } from "@/server/auth";
import { errorResponse, notFound, unauthorized } from "@/server/errors";
type Ctx = { params: Promise<{ websiteId: string }> };
export async function GET(req: Request, ctx: Ctx) {
  try {
    const { websiteId } = await ctx.params;
    const signedIn = await getAuthUser(req);
    const user = signedIn?.authScope === "setup" ? null : signedIn;
    const share = await getShareFromRequest(req);
    const website = user && !user.passwordChangeRequired
      ? await getWebsiteForUser(user, websiteId)
      : await shareCanViewWebsite(req, websiteId)
        ? await prisma.website.findFirst({ where: { id: websiteId, deletedAt: null } })
        : null;
    if (!user && !website) throw unauthorized();
    if (!website) throw notFound("Website not found");
    // Board shares see aggregates, not the per-visitor activity log.
    const hideLog = !user && share?.shareType === SHARE_TYPES.board;
    const since = new Date(Date.now() - 30 * 60 * 1000);
    const dimension = (column: string) => prisma.$queryRawUnsafe<{ x: string; y: bigint }[]>(
        `SELECT COALESCE(s.${column}, 'Unknown') AS x, COUNT(DISTINCT e.session_id)::bigint AS y
         FROM website_event e JOIN session s ON s.id = e.session_id
         WHERE e.website_id = $1::uuid AND e.created_at >= $2
         GROUP BY x ORDER BY y DESC LIMIT 10`, websiteId, since);
    const [totals, series, pages, referrers, countries, browsers, devices, systems, eventNames, events] = await Promise.all([
      prisma.$queryRawUnsafe<Record<string, bigint>[]>(
        `SELECT COUNT(*) FILTER (WHERE event_type = 1)::bigint AS pageviews,
                COUNT(DISTINCT session_id)::bigint AS visitors,
                COUNT(DISTINCT visit_id)::bigint AS visits,
                COUNT(*) FILTER (WHERE event_type = 2)::bigint AS events
         FROM website_event WHERE website_id = $1::uuid AND created_at >= $2`, websiteId, since),
      prisma.$queryRawUnsafe<{ bucket: Date; pageviews: bigint; visitors: bigint }[]>(
        `SELECT date_trunc('minute', created_at) AS bucket,
                COUNT(*) FILTER (WHERE event_type = 1)::bigint AS pageviews,
                COUNT(DISTINCT session_id)::bigint AS visitors
         FROM website_event WHERE website_id = $1::uuid AND created_at >= $2
         GROUP BY bucket ORDER BY bucket`, websiteId, since),
      prisma.$queryRawUnsafe<{ x: string; y: bigint }[]>(
        `SELECT COALESCE(url_path, '/') AS x, COUNT(*)::bigint AS y FROM website_event
         WHERE website_id = $1::uuid AND created_at >= $2 AND event_type = 1
         GROUP BY x ORDER BY y DESC LIMIT 10`, websiteId, since),
      prisma.$queryRawUnsafe<{ x: string; y: bigint }[]>(
        `SELECT COALESCE(referrer_domain, 'Direct') AS x, COUNT(*)::bigint AS y FROM website_event
         WHERE website_id = $1::uuid AND created_at >= $2 AND event_type = 1
         GROUP BY x ORDER BY y DESC LIMIT 10`, websiteId, since),
      prisma.$queryRawUnsafe<{ x: string; y: bigint }[]>(
        `SELECT COALESCE(s.country, 'Unknown') AS x, COUNT(DISTINCT e.session_id)::bigint AS y
         FROM website_event e JOIN session s ON s.id = e.session_id
         WHERE e.website_id = $1::uuid AND e.created_at >= $2
         GROUP BY x ORDER BY y DESC LIMIT 10`, websiteId, since),
      dimension("browser"),
      dimension("device"),
      dimension("os"),
      prisma.$queryRawUnsafe<{ x: string; y: bigint }[]>(
        `SELECT event_name AS x, COUNT(*)::bigint AS y FROM website_event
         WHERE website_id = $1::uuid AND created_at >= $2 AND event_type = 2 AND event_name IS NOT NULL
         GROUP BY x ORDER BY y DESC LIMIT 10`, websiteId, since),
      prisma.websiteEvent.findMany({
        where: { websiteId, createdAt: { gte: since } },
        orderBy: { createdAt: "desc" }, take: 50,
        include: { session: { select: { country: true, city: true, browser: true, os: true, device: true, distinctId: true } } },
      }),
    ]);
    const activeRows = await prisma.$queryRawUnsafe<{ visitors: bigint }[]>(
      `SELECT COUNT(DISTINCT session_id)::bigint AS visitors FROM website_event
       WHERE website_id = $1::uuid AND created_at >= NOW() - INTERVAL '5 minutes'`, websiteId);
    return NextResponse.json({
      active: Number(activeRows[0].visitors),
      totals: {
        pageviews: Number(totals[0].pageviews),
        visitors: Number(totals[0].visitors),
        visits: Number(totals[0].visits),
        events: Number(totals[0].events),
      },
      series: series.map((r) => ({ x: new Date(r.bucket).toISOString(), pageviews: Number(r.pageviews), visitors: Number(r.visitors) })),
      pages: pages.map((r) => ({ x: r.x, y: Number(r.y) })),
      referrers: referrers.map((r) => ({ x: r.x, y: Number(r.y) })),
      countries: countries.map((r) => ({ x: r.x, y: Number(r.y) })),
      browsers: browsers.map((r) => ({ x: r.x, y: Number(r.y) })),
      devices: devices.map((r) => ({ x: r.x, y: Number(r.y) })),
      systems: systems.map((r) => ({ x: r.x, y: Number(r.y) })),
      eventNames: eventNames.map((r) => ({ x: r.x, y: Number(r.y) })),
      events: hideLog ? [] : events.map((e) => ({
        id: e.id, createdAt: e.createdAt, eventType: e.eventType, eventName: e.eventName,
        urlPath: e.urlPath, referrerDomain: e.referrerDomain,
        sessionId: e.sessionId, country: e.session.country, city: e.session.city,
        browser: e.session.browser, os: e.session.os, device: e.session.device,
        distinctId: e.session.distinctId,
      })),
    });
  } catch (error) { return errorResponse(error); }
}
