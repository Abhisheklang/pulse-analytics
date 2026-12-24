import { randomBytes } from "crypto";
import { z } from "zod";
import { prisma } from "./db";
import { ApiError, badRequest, notFound } from "./errors";
import { canUpdateEntity, hashPassword, SHARE_TYPES } from "./auth";
import { bucketSeries, parseRange, Range } from "./analytics";
import { clientIp, geoHeaders, parseUserAgent, saltWindow, uuidFromHash } from "./ingestion";

// Shared helpers for teams, links, pixels, boards and shares.

export function slugify(name: string) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return base || "item";
}

export function randomSlug(length = 10) {
  return randomBytes(length).toString("base64url").replace(/[^a-zA-Z0-9]/g, "").slice(0, length).toLowerCase();
}

export async function uniqueSlug(
  table: "link" | "pixel" | "share", preferred?: string | null,
) {
  const check = async (slug: string) => {
    if (table === "link") return prisma.link.findUnique({ where: { slug } });
    if (table === "pixel") return prisma.pixel.findUnique({ where: { slug } });
    return prisma.share.findUnique({ where: { slug } });
  };
  if (preferred) {
    const slug = slugify(preferred);
    if (await check(slug)) throw badRequest("That slug is already in use");
    return slug;
  }
  for (let i = 0; i < 10; i++) {
    const slug = randomSlug(16);
    if (!(await check(slug))) return slug;
  }
  throw new ApiError(500, "server-error", "Could not allocate a slug");
}

export const shareParametersSchema = z.object({
  allowFiltering: z.boolean().optional(),
  theme: z.enum(["light", "dark", "system"]).optional(),
}).passthrough();

// Expiry is optional. When set it must be in the future and at most five
// years out. Null clears it on update.
export const shareExpirySchema = z.string().datetime({ offset: true }).nullable().optional()
  .refine((value) => {
    if (!value) return true;
    const at = new Date(value).getTime();
    return at > Date.now() && at <= Date.now() + 5 * 365 * 86400000;
  }, "Expiry must be in the future, within five years");

export const sharePasswordSchema = z.string().min(8).max(200).nullable().optional();

export const shareCreateSchema = z.object({
  name: z.string().min(1).max(100),
  parameters: shareParametersSchema.optional(),
  slug: z.string().min(10).max(60).optional(),
  expiresAt: shareExpirySchema,
  password: sharePasswordSchema,
  embeddable: z.boolean().optional(),
});

export function shareExpired(share: { expiresAt: Date | null }) {
  return Boolean(share.expiresAt && share.expiresAt.getTime() <= Date.now());
}

export function assertShareLive(share: { expiresAt: Date | null }) {
  if (shareExpired(share)) {
    throw new ApiError(410, "share-expired", "This share link has expired");
  }
}

export function shareShape(share: {
  id: string; entityId: string; name: string; shareType: number; slug: string;
  parameters: unknown; passwordHash?: string | null; embeddable?: boolean;
  expiresAt: Date | null; createdAt: Date; updatedAt: Date;
}) {
  // The password hash never leaves the server. Callers only learn whether
  // a password is set, and whether the share may be embedded.
  const { passwordHash, ...rest } = share;
  return {
    ...rest,
    hasPassword: Boolean(passwordHash),
    embeddable: Boolean(share.embeddable),
    expiresAt: share.expiresAt?.toISOString() ?? null,
    expired: shareExpired(share),
    url: `/share/${share.slug}`,
    embedUrl: `/embed/${share.slug}`,
  };
}

export async function listShares(entityId: string, shareType: number) {
  const shares = await prisma.share.findMany({
    where: { entityId, shareType }, orderBy: { createdAt: "asc" }, take: 1000,
  });
  return shares.map(shareShape);
}

export async function createShare(entityId: string, shareType: number, body: unknown) {
  const parsed = shareCreateSchema.safeParse(body);
  if (!parsed.success) throw badRequest("Check the share name and expiry");
  const slug = await uniqueSlug("share", parsed.data.slug);
  const share = await prisma.share.create({
    data: {
      entityId, shareType, slug, name: parsed.data.name.trim(),
      parameters: (parsed.data.parameters || {}) as object,
      passwordHash: parsed.data.password ? hashPassword(parsed.data.password) : null,
      embeddable: Boolean(parsed.data.embeddable),
      expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null,
    },
  });
  return shareShape(share);
}

export async function entitySummary(shareType: number, entityId: string) {
  if (shareType === SHARE_TYPES.website) {
    const website = await prisma.website.findFirst({ where: { id: entityId, deletedAt: null } });
    if (!website) return null;
    return { type: "website", id: website.id, name: website.name, domain: website.domain };
  }
  if (shareType === SHARE_TYPES.link) {
    const link = await prisma.link.findFirst({ where: { id: entityId, deletedAt: null } });
    if (!link) return null;
    return { type: "link", id: link.id, name: link.name, url: link.url, slug: link.slug };
  }
  if (shareType === SHARE_TYPES.pixel) {
    const pixel = await prisma.pixel.findFirst({ where: { id: entityId, deletedAt: null } });
    if (!pixel) return null;
    return { type: "pixel", id: pixel.id, name: pixel.name, slug: pixel.slug };
  }
  if (shareType === SHARE_TYPES.board) {
    const board = await prisma.board.findFirst({ where: { id: entityId, deletedAt: null } });
    if (!board) return null;
    return {
      type: "board", id: board.id, name: board.name, description: board.description,
      boardType: board.type, parameters: board.parameters,
    };
  }
  return null;
}

export async function entityOwner(shareType: number, entityId: string) {
  if (shareType === SHARE_TYPES.website) {
    return prisma.website.findFirst({ where: { id: entityId, deletedAt: null }, select: { userId: true, teamId: true } });
  }
  if (shareType === SHARE_TYPES.link) {
    return prisma.link.findFirst({ where: { id: entityId, deletedAt: null }, select: { userId: true, teamId: true } });
  }
  if (shareType === SHARE_TYPES.pixel) {
    return prisma.pixel.findFirst({ where: { id: entityId, deletedAt: null }, select: { userId: true, teamId: true } });
  }
  if (shareType === SHARE_TYPES.board) {
    return prisma.board.findFirst({ where: { id: entityId, deletedAt: null }, select: { userId: true, teamId: true } });
  }
  return null;
}

export async function requireShareUpdate(
  user: { id: string; role: string }, share: { entityId: string; shareType: number },
) {
  const owner = await entityOwner(share.shareType, share.entityId);
  if (!owner || !(await canUpdateEntity(user, owner))) throw notFound("Share not found");
}

// ---- Link and pixel analytics -------------------------------------------
// Clicks and loads live in the same fact table as pageviews, scoped by
// link_id or pixel_id with event types 3 and 4.

export type TrackedKind = "link" | "pixel";
const scopeColumn = (kind: TrackedKind) => (kind === "link" ? "link_id" : "pixel_id");
const eventType = (kind: TrackedKind) => (kind === "link" ? 3 : 4);

async function trackedStats(kind: TrackedKind, id: string, range: Range) {
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT COUNT(*)::bigint AS views,
            COUNT(DISTINCT e.session_id)::bigint AS visitors,
            COUNT(DISTINCT e.visit_id)::bigint AS visits
     FROM website_event e
     WHERE e.${scopeColumn(kind)} = $1::uuid AND e.event_type = $2
       AND e.created_at >= $3 AND e.created_at <= $4`,
    id, eventType(kind), range.start, range.end,
  );
  return {
    views: Number(rows[0].views),
    visitors: Number(rows[0].visitors),
    visits: Number(rows[0].visits),
  };
}

export async function trackedAnalytics(kind: TrackedKind, id: string, params: URLSearchParams) {
  const range = parseRange(params);
  const span = range.end.getTime() - range.start.getTime();
  const prevRange = params.get("compare") === "yoy"
    ? { ...range, start: new Date(range.start.getTime() - 365 * 86400000), end: new Date(range.end.getTime() - 365 * 86400000) }
    : { ...range, start: new Date(range.start.getTime() - span), end: range.start };
  const [current, previous] = await Promise.all([
    trackedStats(kind, id, range), trackedStats(kind, id, prevRange),
  ]);
  const shape = (key: keyof typeof current) => ({ value: current[key], prev: previous[key] });

  const seriesRows = await prisma.$queryRawUnsafe<{ bucket: Date; views: bigint; visitors: bigint }[]>(
    `SELECT date_trunc('${range.unit}', e.created_at AT TIME ZONE $5) AS bucket,
            COUNT(*)::bigint AS views,
            COUNT(DISTINCT e.session_id)::bigint AS visitors
     FROM website_event e
     WHERE e.${scopeColumn(kind)} = $1::uuid AND e.event_type = $2
       AND e.created_at >= $3 AND e.created_at <= $4
     GROUP BY bucket ORDER BY bucket`,
    id, eventType(kind), range.start, range.end, range.timezone,
  );
  const series = bucketSeries(seriesRows, range, (row, x) => ({
    x,
    pageviews: row ? Number(row.views) : 0,
    visitors: row ? Number(row.visitors) : 0,
  }));

  const dimensions: Record<string, string> = {
    referrer: "e.referrer_domain",
    utmSource: "e.utm_source",
    utmCampaign: "e.utm_campaign",
    browser: "s.browser",
    os: "s.os",
    device: "s.device",
    country: "s.country",
    region: "s.region",
    city: "s.city",
    language: "s.language",
  };
  const metrics: Record<string, { x: string; y: number }[]> = {};
  await Promise.all(Object.entries(dimensions).map(async ([type, column]) => {
    const rows = await prisma.$queryRawUnsafe<{ x: string; y: bigint }[]>(
      `SELECT COALESCE(${column}, '') AS x, COUNT(*)::bigint AS y
       FROM website_event e JOIN session s ON s.id = e.session_id
       WHERE e.${scopeColumn(kind)} = $1::uuid AND e.event_type = $2
         AND e.created_at >= $3 AND e.created_at <= $4
       GROUP BY x ORDER BY y DESC LIMIT 10`,
      id, eventType(kind), range.start, range.end,
    );
    metrics[type] = rows.map((r) => ({ x: String(r.x || "(none)"), y: Number(r.y) }));
  }));

  return {
    stats: { views: shape("views"), visitors: shape("visitors"), visits: shape("visits") },
    series,
    metrics,
  };
}

export async function trackedCharts(kind: TrackedKind, ids: string[]) {
  const since = new Date(Date.now() - 30 * 86400000);
  const result: Record<string, { visitors: number; views: number; series: number[] }> = {};
  // Ten charts at a time: parallel enough to hide round trips, bounded
  // enough not to flood the connection pool on a long list.
  for (let i = 0; i < ids.length; i += 10) {
    await Promise.all(ids.slice(i, i + 10).map(async (id) => {
    const rows = await prisma.$queryRawUnsafe<{ day: Date; visitors: bigint; views: bigint }[]>(
      `SELECT date_trunc('day', created_at) AS day,
              COUNT(DISTINCT session_id)::bigint AS visitors,
              COUNT(*)::bigint AS views
       FROM website_event
       WHERE ${scopeColumn(kind)} = $1::uuid AND event_type = $2 AND created_at >= $3
       GROUP BY day ORDER BY day`,
      id, eventType(kind), since,
    );
    const byDay = new Map(rows.map((r) => [new Date(r.day).toDateString(), r]));
    const series: number[] = [];
    let visitors = 0;
    let views = 0;
    for (let d = 29; d >= 0; d--) {
      const row = byDay.get(new Date(Date.now() - d * 86400000).toDateString());
      series.push(row ? Number(row.visitors) : 0);
      if (row) { visitors += Number(row.visitors); views += Number(row.views); }
    }
    result[id] = { visitors, views, series };
    }));
  }
  return result;
}

// Records one link click or pixel load. Visitor identity follows the same
// rules as the tracker: hashed signals, rotating salt, no stored address.
export async function recordTrackedHit(
  req: Request, kind: TrackedKind, entity: { id: string; slug: string },
) {
  const ua = req.headers.get("user-agent") || "";
  if (!process.env.DISABLE_BOT_CHECK && /bot|crawler|spider|headless|pingdom|uptime|monitor/i.test(ua)) {
    return;
  }
  const sessionId = uuidFromHash(
    [kind, entity.id, clientIp(req), ua, saltWindow(), process.env.APP_SECRET || ""].join("|"),
  );
  const visitId = uuidFromHash(`${sessionId}:${Math.floor(Date.now() / 3600000)}`);
  const { browser, os, device } = parseUserAgent(ua);
  const location = geoHeaders(req);
  const language = (req.headers.get("accept-language") || "").split(",")[0]?.slice(0, 35) || null;
  await prisma.session.upsert({
    where: { id: sessionId },
    create: {
      id: sessionId,
      websiteId: null,
      linkId: kind === "link" ? entity.id : null,
      pixelId: kind === "pixel" ? entity.id : null,
      browser, os, device, language,
      country: location.country, region: location.region, city: location.city,
    },
    update: {},
  });
  let referrer: URL | null = null;
  try {
    const raw = req.headers.get("referer");
    if (raw) referrer = new URL(raw);
  } catch { referrer = null; }
  const url = new URL(req.url);
  await prisma.websiteEvent.create({
    data: {
      websiteId: null,
      linkId: kind === "link" ? entity.id : null,
      pixelId: kind === "pixel" ? entity.id : null,
      sessionId, visitId,
      urlPath: url.pathname.slice(0, 500),
      urlQuery: url.search ? url.search.slice(1, 500) : null,
      utmSource: url.searchParams.get("utm_source"),
      utmMedium: url.searchParams.get("utm_medium"),
      utmCampaign: url.searchParams.get("utm_campaign"),
      utmTerm: url.searchParams.get("utm_term"),
      utmContent: url.searchParams.get("utm_content"),
      referrerPath: referrer ? referrer.pathname.slice(0, 500) : null,
      referrerQuery: referrer && referrer.search ? referrer.search.slice(1, 500) : null,
      referrerDomain: referrer ? referrer.hostname : null,
      eventType: eventType(kind),
      hostname: url.hostname,
    },
  });
}

export const boardParametersSchema = z.object({
  rows: z.array(z.object({
    id: z.string().max(60),
    columns: z.array(z.object({
      id: z.string().max(60),
      width: z.number().min(1).max(12).optional(),
      widget: z.object({
        type: z.string().min(1).max(60),
        title: z.string().max(120).optional(),
        description: z.string().max(300).optional(),
        entityType: z.enum(["website", "link", "pixel"]).optional(),
        entityId: z.string().uuid().optional(),
        dimension: z.string().max(40).optional(),
        text: z.string().max(2000).optional(),
      }).nullable().optional(),
    }).passthrough()).max(6),
  }).passthrough()).max(12),
}).passthrough();

export function parseBoardParameters(body: unknown) {
  if (body === undefined || body === null) return { rows: [] };
  const parsed = boardParametersSchema.safeParse(body);
  if (!parsed.success) throw badRequest("Invalid board layout");
  return parsed.data;
}
