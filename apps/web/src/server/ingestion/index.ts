import { createHash, createHmac } from "crypto";
import { prisma } from "../db";
import { badRequest, notFound } from "../errors";
import { recordError } from "../wave5";
import { forwardEvent } from "../pulse";
import { isShielded } from "../shields";

export const CORS_HEADERS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type, x-pulse-cache",
  "access-control-max-age": "86400",
};

export function uuidFromHash(input: string) {
  const hash = createHash("sha256").update(input).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

export function saltWindow() {
  const now = new Date();
  const rotation = process.env.SALT_ROTATION || "month";
  if (rotation === "day") return now.toISOString().slice(0, 10);
  if (rotation === "week") return `${now.getUTCFullYear()}-w${Math.ceil(now.getUTCDate() / 7)}-${now.getUTCMonth()}`;
  if (rotation === "hour") return now.toISOString().slice(0, 13);
  return now.toISOString().slice(0, 7);
}

export function parseUserAgent(ua: string) {
  const browser = /Edg\//.test(ua) ? "Edge"
    : /OPR\//.test(ua) ? "Opera"
    : /Firefox\//.test(ua) ? "Firefox"
    : /Chrome\//.test(ua) ? "Chrome"
    : /Safari\//.test(ua) ? "Safari" : "Unknown";
  const os = /Windows/.test(ua) ? "Windows"
    : /Android/.test(ua) ? "Android"
    : /iPhone|iPad|iOS/.test(ua) ? "iOS"
    : /Mac OS/.test(ua) ? "macOS"
    : /Linux/.test(ua) ? "Linux" : "Unknown";
  const device = /iPad|Tablet/.test(ua) ? "tablet" : /Mobi|Android|iPhone/.test(ua) ? "mobile" : "desktop";
  return { browser, os, device };
}

const BOT_PATTERN = /bot|crawler|spider|headless|pingdom|uptime|monitor/i;

// Traffic from a local hostname is a developer testing their own site,
// often in a headless browser. It is never flagged as a bot, so local
// pageviews show in reports the same way production traffic does.
export function isLocalHostname(hostname: string | null | undefined) {
  if (!hostname) return false;
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "").split(":")[0];
  return host === "localhost" || host.endsWith(".localhost")
    || host === "127.0.0.1" || host.startsWith("127.")
    || host === "::1" || host === "0.0.0.0";
}

function payloadHostname(payload: Record<string, unknown>) {
  if (payload.hostname) return String(payload.hostname);
  try { return new URL(String(payload.url || "")).hostname; } catch { return null; }
}

// Forwarded address and location headers are only believed when the
// operator says a trusted proxy sets them. Otherwise any caller could
// spoof a visitor identity or a country.
export function trustProxyHeaders() {
  return process.env.TRUSTED_PROXIES === "true" || Boolean(process.env.CLIENT_IP_HEADER);
}

export function clientIp(req: Request) {
  const header = process.env.CLIENT_IP_HEADER;
  const raw = (header && req.headers.get(header))
    || (trustProxyHeaders()
      ? req.headers.get("x-forwarded-for") || req.headers.get("x-real-ip")
      : null)
    || "127.0.0.1";
  return raw.split(",")[0].trim();
}

export function geoHeaders(req: Request) {
  if (!trustProxyHeaders()) return { country: null, region: null, city: null };
  return {
    country: req.headers.get("cf-ipcountry") || req.headers.get("x-vercel-ip-country") || null,
    region: req.headers.get("x-vercel-ip-country-region") || null,
    city: req.headers.get("x-vercel-ip-city") || null,
  };
}

type CachePayload = { websiteId: string; sessionId: string; visitId: string; iat: number };

function cacheSecret() {
  const value = process.env.APP_SECRET;
  if (process.env.NODE_ENV === "production" && (!value || value.length < 32)) return null;
  return value || "pulse-development-secret";
}

export function signCache(payload: CachePayload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const key = cacheSecret();
  if (!key) throw new Error("APP_SECRET must be set to a long random value in production");
  const sig = createHmac("sha256", key).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function readCache(token: string | undefined): CachePayload | null {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const key = cacheSecret();
  if (!key) return null;
  const expected = createHmac("sha256", key).update(body).digest("base64url");
  if (sig !== expected) return null;
  try { return JSON.parse(Buffer.from(body, "base64url").toString()); } catch { return null; }
}

function typedValue(value: unknown) {
  if (typeof value === "number") return { dataType: 2, numberValue: value };
  if (typeof value === "boolean") return { dataType: 3, stringValue: String(value) };
  if (Array.isArray(value)) return { dataType: 5, stringValue: JSON.stringify(value).slice(0, 500) };
  return { dataType: 1, stringValue: String(value).slice(0, 500) };
}


// Reserved engagement events from the tracker. Only the properties named
// here are stored, whatever the caller sent. That is the guarantee behind
// form tracking: field names and values cannot ride along, and outbound
// or download query strings, which can carry tokens, are dropped.
const RESERVED_EVENTS = new Set([
  "scroll-depth", "outbound-click", "file-download", "form-submit",
]);

function cleanPath(value: unknown) {
  const text = String(value || "").trim();
  if (!text) return null;
  try {
    return new URL(text, "https://example.com").pathname.slice(0, 500);
  } catch {
    return text.split(/[?#]/)[0].slice(0, 500) || null;
  }
}

function cleanDomain(value: unknown) {
  const text = String(value || "").trim().toLowerCase();
  try {
    const host = text.includes("://") ? new URL(text).hostname : text.split("/")[0];
    return /^[a-z0-9.-]{1,253}$/.test(host) ? host : null;
  } catch {
    return null;
  }
}

export function sanitizeReservedEvent(
  eventName: string | null, data: Record<string, unknown>,
): Record<string, unknown> {
  if (!eventName || !RESERVED_EVENTS.has(eventName)) return data;
  if (eventName === "scroll-depth") {
    const depth = typeof data.depth === "number" && Number.isFinite(data.depth)
      ? Math.min(100, Math.max(0, Math.round(data.depth))) : null;
    return depth === null ? {} : { depth };
  }
  if (eventName === "outbound-click") {
    const domain = cleanDomain(data.destinationDomain || data.destination);
    if (!domain) return {};
    return {
      destinationDomain: domain,
      destinationPath: cleanPath(data.destinationPath || data.destination) || "/",
    };
  }
  if (eventName === "file-download") {
    const rawName = String(data.fileName || "").split(/[?#]/)[0];
    const fileName = rawName.split("/").pop()?.slice(0, 200) || "";
    if (!fileName) return {};
    const extension = (fileName.includes(".")
      ? fileName.split(".").pop() || "" : "").toLowerCase().slice(0, 20);
    const domain = cleanDomain(data.destinationDomain || data.destination);
    return {
      fileName,
      ...(extension ? { extension } : {}),
      ...(domain ? { destinationDomain: domain } : {}),
      destinationPath: cleanPath(data.destinationPath || data.destination) || "/",
    };
  }
  // form-submit: name, action path, method and a count. Nothing else.
  const formName = String(data.formName || "Form")
    .replace(/[^\w .:-]/g, "").trim().slice(0, 100) || "Form";
  const method = String(data.method || "").toUpperCase() === "GET" ? "GET" : "POST";
  const fieldCount = typeof data.fieldCount === "number" && Number.isFinite(data.fieldCount)
    ? Math.min(500, Math.max(0, Math.round(data.fieldCount))) : 0;
  return {
    formName,
    actionPath: cleanPath(data.actionPath) || "/",
    method,
    fieldCount,
  };
}

export type SendBody = {
  type?: string;
  payload?: Record<string, unknown>;
};

export async function handleSend(req: Request, body: SendBody) {
  const type = body.type || "event";
  const payload = (body.payload || {}) as Record<string, unknown>;
  const websiteId = String(payload.website || payload.websiteId || "");
  if (!websiteId) throw badRequest("Missing website id");
  const website = await prisma.website.findFirst({ where: { id: websiteId, deletedAt: null } });
  if (!website) throw notFound("Website not found");

  const ua = req.headers.get("user-agent") || "";
  const isBot = BOT_PATTERN.test(ua) && !isLocalHostname(payloadHostname(payload));

  // Shields: the owner's own traffic is dropped before anything is
  // stored, session included. The address is compared in memory only
  // and never persisted. A shield lookup failure lets the event through
  // rather than losing real traffic to a settings hiccup.
  let shieldPath = "/";
  try {
    const parsed = new URL(String(payload.url || "/"), "https://example.com");
    shieldPath = parsed.pathname + (parsed.hash.startsWith("#/") ? parsed.hash : "");
  } catch { /* keep the root path */ }
  const shielded = await isShielded(websiteId, {
    ip: clientIp(req),
    hostname: payloadHostname(payload),
    country: geoHeaders(req).country,
    path: shieldPath,
  }).catch(() => false);
  if (shielded) return { ok: true, dropped: "shield" };

  const distinctId = payload.id ? String(payload.id) : payload.distinctId ? String(payload.distinctId) : null;
  const cached = readCache(typeof payload.cache === "string" ? payload.cache : req.headers.get("x-pulse-cache") || undefined);
  let sessionId: string;
  let visitId: string;
  const now = Date.now();
  if (cached && cached.websiteId === websiteId) {
    sessionId = cached.sessionId;
    visitId = now - cached.iat > 30 * 60 * 1000
      ? uuidFromHash(`${sessionId}:${Math.floor(now / 3600000)}:${now}`)
      : cached.visitId;
  } else {
    sessionId = uuidFromHash([
      websiteId, clientIp(req), ua, saltWindow(),
      process.env.APP_SECRET || "", distinctId || "",
      typeof payload.salt === "string" ? payload.salt : "",
    ].join("|"));
    visitId = uuidFromHash(`${sessionId}:${Math.floor(now / 3600000)}`);
  }

  const { browser, os, device } = parseUserAgent(ua);
  const location = geoHeaders(req);
  await prisma.session.upsert({
    where: { id: sessionId },
    create: {
      id: sessionId, websiteId, browser, os, device,
      screen: payload.screen ? String(payload.screen) : null,
      language: payload.language ? String(payload.language).slice(0, 35) : null,
      country: location.country, region: location.region, city: location.city,
      distinctId, isBot,
    },
    update: { ...(distinctId ? { distinctId } : {}), isBot },
  });

  if (type === "error" && isBot) {
    return { ok: true, dropped: "bot" };
  }
  if (type === "error") {
    const result = await recordError({
      websiteId, sessionId, visitId, browser, os, device,
      payload: { ...payload, url: payload.url || "/" },
    });
    return { cache: signCache({ websiteId, sessionId, visitId, iat: now }), sessionId, visitId, ...result };
  }

  if (type === "identify") {
    const data = (payload.data || {}) as Record<string, unknown>;
    if (distinctId) {
      await prisma.sessionLink.upsert({
        where: { websiteId_sessionId_distinctId: { websiteId, sessionId, distinctId } },
        create: { websiteId, sessionId, distinctId },
        update: {},
      });
    }
    // One transaction for the whole identify payload instead of a
    // round trip per key. Keys are unique, so the upserts cannot
    // conflict with each other.
    const entries = Object.entries(data).slice(0, 50);
    if (entries.length) {
      await prisma.$transaction(entries.map(([key, value]) => {
        const typed = typedValue(value);
        return prisma.sessionData.upsert({
          where: { websiteId_sessionId_dataKey: { websiteId, sessionId, dataKey: key.slice(0, 100) } },
          create: { websiteId, sessionId, dataKey: key.slice(0, 100), distinctId, ...typed },
          update: { distinctId, ...typed },
        });
      }));
    }
    return { cache: signCache({ websiteId, sessionId, visitId, iat: now }), sessionId, visitId };
  }

  let url: URL | null = null;
  try { url = new URL(String(payload.url || "/"), `https://${payload.hostname || website.domain || "example.com"}`); } catch { url = null; }
  let referrer: URL | null = null;
  try { if (payload.referrer) referrer = new URL(String(payload.referrer)); } catch { referrer = null; }
  const selfReferral = referrer && url && referrer.hostname === url.hostname;
  const query = url ? url.searchParams : new URLSearchParams();
  const eventName = payload.name ? String(payload.name).slice(0, 100) : null;
  const eventType = type === "performance" ? 5 : eventName ? 2 : 1;
  const data = sanitizeReservedEvent(
    eventName, (payload.data || {}) as Record<string, unknown>);

  const event = await prisma.websiteEvent.create({
    data: {
      websiteId, sessionId, visitId,
      // Hash routed apps put the route after #/, so keep that part in
      // the path or every screen would report as the same page. Plain
      // in-page anchors are still dropped.
      urlPath: url
        ? (url.pathname + (url.hash.startsWith("#/") ? url.hash : "")).slice(0, 500)
        : "/",
      urlQuery: url && url.search ? url.search.slice(1, 500) : null,
      utmSource: query.get("utm_source"),
      utmMedium: query.get("utm_medium"),
      utmCampaign: query.get("utm_campaign"),
      utmTerm: query.get("utm_term"),
      utmContent: query.get("utm_content"),
      referrerPath: referrer && !selfReferral ? referrer.pathname.slice(0, 500) : null,
      referrerQuery: referrer && !selfReferral && referrer.search ? referrer.search.slice(1, 500) : null,
      referrerDomain: referrer && !selfReferral ? referrer.hostname : null,
      pageTitle: payload.title ? String(payload.title).slice(0, 500) : null,
      gclid: query.get("gclid"), fbclid: query.get("fbclid"), msclkid: query.get("msclkid"),
      ttclid: query.get("ttclid"), liFatId: query.get("li_fat_id"), twclid: query.get("twclid"),
      eventType, eventName,
      tag: payload.tag ? String(payload.tag).slice(0, 100) : null,
      statusCode: typeof payload.status === "number"
        && payload.status >= 100 && payload.status <= 599
        ? Math.round(payload.status) : null,
      hostname: payload.hostname ? String(payload.hostname).slice(0, 255) : url ? url.hostname : null,
      lcp: typeof data.lcp === "number" ? data.lcp : null,
      inp: typeof data.inp === "number" ? data.inp : null,
      cls: typeof data.cls === "number" ? data.cls : null,
      fcp: typeof data.fcp === "number" ? data.fcp : null,
      ttfb: typeof data.ttfb === "number" ? data.ttfb : null,
    },
  });

  const properties = Object.entries(data).slice(0, 50);
  if (properties.length) {
    await prisma.eventData.createMany({
      data: properties.map(([key, value]) => ({
        websiteId, websiteEventId: event.id, dataKey: key.slice(0, 100), ...typedValue(value),
      })),
    });
  }
  // Forward accepted pageviews and events to the site webhook, if one is
  // configured. Delivery failures are logged there, never raised here.
  if (!isBot) await forwardEvent({
    websiteId, eventType, eventName,
    urlPath: event.urlPath, hostname: event.hostname, sessionId,
    data: Object.fromEntries(properties.slice(0, 20)),
  }).catch(() => undefined);
  if (typeof data.revenue === "number" && eventType === 2) {
    await prisma.revenue.create({
      data: {
        websiteId, sessionId, eventId: event.id, eventName,
        currency: typeof data.currency === "string" ? data.currency.slice(0, 10) : "USD",
        revenue: data.revenue,
      },
    });
  }
  return { cache: signCache({ websiteId, sessionId, visitId, iat: now }), sessionId, visitId };
}
