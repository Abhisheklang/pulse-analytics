import { createHash, createHmac, randomUUID } from "crypto";
import { prisma } from "../db";
import { badRequest, notFound } from "../errors";
import { recordError } from "../wave5";
import { forwardEvent } from "../pulse";
import { isShielded } from "../shields";
import {
  RateTracker, classifyBot, isOriginAllowed, isTrustedIp, maskPath,
  matchExclusion, matchesAnyPattern, networkFromHeaders, parseBotConfig,
  parseTrackerConfig, sanitizeSignals,
  type BotCategory, type BotConfig, type NetworkFields, type TrackerConfig,
} from "../bots";
import { classifyChannel } from "../channels";
import { evaluateNotificationRules } from "../gaps";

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

// ISP, organisation, usage type, connection type and ASN, from the
// headers a trusted proxy or a paid geo database sets. Header names
// can be pointed elsewhere with PULSE_ASN_HEADER and friends. When
// proxy headers are not trusted these stay empty, because a caller
// could otherwise claim any network it likes.
export function networkHeaders(req: Request): NetworkFields {
  const empty: NetworkFields = {
    asn: null, isp: null, organization: null,
    usageType: null, connectionType: null,
  };
  if (!trustProxyHeaders()) return empty;
  return networkFromHeaders(
    (name) => req.headers.get(name),
    process.env as Record<string, string | undefined>,
  );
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
// form tracking: field names the site did not mark, field values and
// copied text cannot ride along, and outbound or download query strings,
// which can carry tokens, are dropped.
const RESERVED_EVENTS = new Set([
  "scroll-depth", "outbound-click", "file-download", "form-submit",
  "button-click", "form-interaction", "input-change", "text-copy",
  "rage-click",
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

function cleanLabel(value: unknown) {
  const text = String(value || "").replace(/\s+/g, " ").trim()
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[email]")
    .replace(/\d[\d\s-]{6,}\d/g, "[number]")
    .slice(0, 80);
  return text || null;
}

function cleanFormName(value: unknown) {
  return String(value || "Form")
    .replace(/[^\w .:-]/g, "").trim().slice(0, 100) || "Form";
}

const FIELD_TYPES = new Set([
  "text", "email", "tel", "url", "search", "number", "date", "time",
  "datetime-local", "month", "week", "checkbox", "radio", "select",
  "textarea", "range", "color", "password",
]);

function cleanFieldData(data: Record<string, unknown>) {
  const fieldType = String(data.fieldType || "text").toLowerCase();
  const out: Record<string, unknown> = {
    // A password field is reported as a password field and nothing
    // more. Its value is never in this object to begin with, and
    // the allowlist here keeps it that way for any caller.
    fieldType: FIELD_TYPES.has(fieldType) ? fieldType : "text",
  };
  if (data.formName) out.formName = cleanFormName(data.formName);
  if (data.fieldName) {
    out.fieldName = String(data.fieldName).replace(/[^\w .:-]/g, "")
      .trim().slice(0, 80);
  }
  if (data.masked === true) out.masked = true;
  return out;
}

export function sanitizeReservedEvent(
  eventName: string | null, data: Record<string, unknown>,
): Record<string, unknown> {
  if (!eventName || !RESERVED_EVENTS.has(eventName)) {
    // Custom events pass through, minus keys that can only be a
    // credential someone sent by mistake.
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data || {})) {
      if (/^(password|passwd|pwd)$/i.test(key)) continue;
      out[key] = value;
    }
    return out;
  }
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
  if (eventName === "button-click" || eventName === "rage-click") {
    const out: Record<string, unknown> = {};
    const label = cleanLabel(data.label);
    if (label) out.label = label;
    if (data.elementId) {
      out.elementId = String(data.elementId).replace(/[^\w:-]/g, "").slice(0, 80);
    }
    if (data.masked === true) out.masked = true;
    if (eventName === "rage-click") {
      const clicks = typeof data.clicks === "number" && Number.isFinite(data.clicks)
        ? Math.min(100, Math.max(0, Math.round(data.clicks))) : 0;
      if (clicks) out.clicks = clicks;
      for (const axis of ["x", "y"] as const) {
        const value = data[axis];
        if (typeof value === "number" && Number.isFinite(value)) {
          out[axis] = Math.min(100000, Math.max(0, Math.round(value / 10) * 10));
        }
      }
    }
    return out;
  }
  if (eventName === "form-interaction" || eventName === "input-change") {
    return cleanFieldData(data);
  }
  if (eventName === "text-copy") {
    const bucket = String(data.sizeBucket || "");
    return ["0", "1-19", "20-99", "100-499", "500+"].includes(bucket)
      ? { sizeBucket: bucket } : {};
  }
  // form-submit: name, action path, method and a count. Nothing else.
  const method = String(data.method || "").toUpperCase() === "GET" ? "GET" : "POST";
  const fieldCount = typeof data.fieldCount === "number" && Number.isFinite(data.fieldCount)
    ? Math.min(500, Math.max(0, Math.round(data.fieldCount))) : 0;
  return {
    formName: cleanFormName(data.formName),
    actionPath: cleanPath(data.actionPath) || "/",
    method,
    fieldCount,
  };
}

// Performance timing phases, from the tracker timing object or flat
// fields on a performance payload. Values are milliseconds, clamped
// so a broken clock cannot store nonsense.
const TIMING_FIELDS = [
  "dnsMs", "tlsMs", "connectMs", "responseMs", "renderMs",
  "domLoadMs", "fullLoadMs",
] as const;

export function sanitizeTiming(
  payload: Record<string, unknown>,
  data: Record<string, unknown>,
): Record<string, number | null> {
  const timing = (payload.timing && typeof payload.timing === "object"
    ? payload.timing : {}) as Record<string, unknown>;
  const out: Record<string, number | null> = {};
  for (const field of TIMING_FIELDS) {
    const raw = timing[field] ?? data[field];
    const value = typeof raw === "number" && Number.isFinite(raw)
      ? Math.min(600000, Math.max(0, Math.round(raw))) : null;
    out[field] = value;
  }
  return out;
}

// Site settings for ingestion, cached briefly. Reading them on every
// event would add a query to the hottest path, and a settings change
// taking a few seconds to land is fine.
type SiteIngestionConfig = {
  bot: BotConfig;
  tracker: TrackerConfig;
  filterBots: boolean;
};
const configCache = new Map<string, { at: number; config: SiteIngestionConfig }>();
const CONFIG_CACHE_MS = 15_000;

async function siteConfig(websiteId: string): Promise<SiteIngestionConfig> {
  const hit = configCache.get(websiteId);
  if (hit && Date.now() - hit.at < CONFIG_CACHE_MS) return hit.config;
  let setting: Record<string, unknown> | null = null;
  try {
    setting = await (prisma as unknown as {
      pulseSiteSetting: {
        findUnique: (args: unknown) => Promise<Record<string, unknown> | null>;
      };
    }).pulseSiteSetting.findUnique({ where: { websiteId } });
  } catch {
    setting = null;
  }
  const config: SiteIngestionConfig = {
    bot: parseBotConfig(setting?.botConfig),
    tracker: parseTrackerConfig(setting?.trackerConfig),
    filterBots: setting?.filterBots !== false,
  };
  configCache.set(websiteId, { at: Date.now(), config });
  return config;
}

// Request rates per visitor identity and bot table writes per site,
// in memory only. Keys are hashes, never raw addresses.
const visitorRate = new RateTracker();
const botStoreRate = new RateTracker();
const BOT_STORE_PER_MINUTE = 600;

function rateKey(websiteId: string, ip: string, ua: string) {
  return createHash("sha256")
    .update(`${websiteId}|${ip}|${ua}`).digest("hex").slice(0, 32);
}

// Bot and excluded traffic is stored in its own table, capped per
// site per minute so a flood cannot fill the database with bot rows.
// Storage failure never fails the request, the traffic is dropped
// either way.
async function storeBotEvent(input: {
  websiteId: string;
  category: BotCategory;
  reason: string | null;
  userAgent: string;
  path: string | null;
  hostname: string | null;
  country: string | null;
  asn: number | null;
  score?: number;
  enabled?: boolean;
}) {
  if (input.enabled === false) return;
  const stored = botStoreRate.record(input.websiteId, 60_000);
  if (stored > BOT_STORE_PER_MINUTE) return;
  try {
    const model = (prisma as unknown as {
      pulseBotEvent?: { create: (args: unknown) => Promise<unknown> };
    }).pulseBotEvent;
    if (!model) return;
    await model.create({
      data: {
        id: randomUUID(),
        websiteId: input.websiteId,
        category: input.category,
        reason: input.reason ? input.reason.slice(0, 300) : "",
        userAgent: input.userAgent.slice(0, 500) || null,
        urlPath: input.path ? input.path.slice(0, 500) : null,
        hostname: input.hostname ? input.hostname.slice(0, 255) : null,
        country: input.country,
        asn: input.asn ? String(input.asn) : null,
        score: input.score || 0,
      },
    });
  } catch {
    // The bot table may not be migrated yet on an older install.
    // Dropping the row is fine, dropping the verdict is not.
  }
}

function isUnknownFieldError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /unknown arg|unknown field|does not exist/i.test(message)
    && /(isp|organization|usageType|connectionType|channel|dnsMs|tlsMs|connectMs|responseMs|renderMs|domLoadMs|fullLoadMs)/.test(message);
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
  const ip = clientIp(req);
  const hostname = payloadHostname(payload);
  const location = geoHeaders(req);
  const network = networkHeaders(req);
  const config = await siteConfig(websiteId);

  let url: URL | null = null;
  try { url = new URL(String(payload.url || "/"), `https://${hostname || website.domain || "example.com"}`); } catch { url = null; }
  let referrer: URL | null = null;
  try { if (payload.referrer) referrer = new URL(String(payload.referrer)); } catch { referrer = null; }
  const selfReferral = referrer && url && referrer.hostname === url.hostname;
  const query = url ? url.searchParams : new URLSearchParams();
  // Hash routed apps put the route after #/, so the route is part of
  // the path patterns see. Plain in-page anchors are not.
  const rawPath = url
    ? url.pathname + (url.hash.startsWith("#/") ? url.hash : "")
    : "/";

  // Shields: the owner's own traffic is dropped before anything is
  // stored, session included. The address is compared in memory only
  // and never persisted. A shield lookup failure lets the event through
  // rather than losing real traffic to a settings hiccup.
  const shielded = await isShielded(websiteId, {
    ip,
    hostname,
    country: location.country,
    path: rawPath,
  }).catch(() => false);
  if (shielded) return { ok: true, dropped: "shield" };

  // Skip patterns from the tracker settings. The tracker also skips
  // these client side, this is the same rule for hand posted events.
  if (matchesAnyPattern(config.tracker.skipPaths, rawPath)) {
    return { ok: true, dropped: "skip" };
  }

  const botContext = {
    enabled: config.bot.storeBotEvents,
    websiteId,
    userAgent: ua,
    path: rawPath,
    hostname,
    country: location.country,
    asn: network.asn,
  };

  if (!isOriginAllowed(config.bot, req.headers.get("origin"), hostname)) {
    await storeBotEvent({
      ...botContext, category: "origin-not-allowed",
      reason: "Origin is not on the allowed list for this site",
    });
    return { ok: true, dropped: "origin" };
  }

  const exclusion = matchExclusion(config.bot, {
    ip,
    asn: network.asn,
    userAgent: ua,
    path: rawPath,
    query: url ? url.search : null,
    hostname,
    country: location.country,
  });
  if (exclusion) {
    await storeBotEvent({
      ...botContext, category: "excluded", reason: exclusion,
    });
    return { ok: true, dropped: "excluded" };
  }

  const trusted = isTrustedIp(config.bot, ip);
  const local = isLocalHostname(hostname);
  const requestsLastMinute = visitorRate.record(
    rateKey(websiteId, ip, ua), 60_000);

  // A hard rate cap sits under bot detection, so even a site that
  // turned detection off cannot be flooded from one identity.
  const hardCap = config.bot.rateLimitPerMinute > 0
    ? Math.max(2400, config.bot.rateLimitPerMinute * 4) : 0;
  if (!trusted && !local && hardCap > 0 && requestsLastMinute > hardCap) {
    await storeBotEvent({
      ...botContext, category: "rate-anomaly", score: 100,
      reason: "Visitor passed the hard request cap for one minute",
    });
    return { ok: true, dropped: "rate" };
  }

  const signals = sanitizeSignals(payload.signals);
  const verdict = trusted || local
    ? { isBot: false, category: null, reason: null, score: 0, signals: [] }
    : classifyBot({
      userAgent: ua,
      header: (name) => req.headers.get(name),
      signals,
      asn: network.asn,
      usageType: network.usageType,
      requestsLastMinute,
      config: config.bot,
    });
  const isBot = verdict.isBot;

  if (isBot && verdict.category) {
    await storeBotEvent({
      ...botContext, category: verdict.category, reason: verdict.reason,
      score: verdict.score,
    });
    // Separate storage is the default: bot traffic never becomes a
    // session or an event. Flag mode, or an owner who turned the
    // bot filter off, keeps the older flagged-session behaviour so
    // those visits can still be counted on purpose. Bot errors are
    // always dropped, they only add noise to the error list.
    if (type === "error" || (config.bot.mode === "separate" && config.filterBots)) {
      return { ok: true, dropped: "bot", category: verdict.category };
    }
  }
  if (type === "error" && isBot) {
    return { ok: true, dropped: "bot" };
  }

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
      websiteId, ip, ua, saltWindow(),
      process.env.APP_SECRET || "", distinctId || "",
      typeof payload.salt === "string" ? payload.salt : "",
    ].join("|"));
    visitId = uuidFromHash(`${sessionId}:${Math.floor(now / 3600000)}`);
  }

  const { browser, os, device } = parseUserAgent(ua);

  // Channel for this touch. Click ids recover a source and medium
  // when the link has no UTM tags, and AI referrers land in their
  // own channels. The session keeps the first real channel it gets.
  const channel = classifyChannel({
    referrerDomain: referrer && !selfReferral ? referrer.hostname : null,
    utmSource: query.get("utm_source"),
    utmMedium: query.get("utm_medium"),
    utmCampaign: query.get("utm_campaign"),
    query: url ? url.search : null,
  });

  // Network fields for the session. Connection type falls back to
  // what the browser reported about its own connection, which is
  // the one network fact a visitor can state about themselves.
  const sessionNetwork: Record<string, unknown> = {};
  if (network.isp) sessionNetwork.isp = network.isp;
  if (network.organization) sessionNetwork.organization = network.organization;
  if (network.usageType) sessionNetwork.usageType = network.usageType;
  const connectionType = network.connectionType || signals.connectionType || null;
  if (connectionType) sessionNetwork.connectionType = connectionType;
  // Channel is set at creation and only upgraded by the guard below,
  // never overwritten by a later weaker touch.
  const sessionNetworkCreate = { ...sessionNetwork, channel: channel.channel };

  const sessionCreate = {
    id: sessionId, websiteId, browser, os, device,
    screen: payload.screen ? String(payload.screen) : null,
    language: payload.language ? String(payload.language).slice(0, 35) : null,
    country: location.country, region: location.region, city: location.city,
    distinctId: distinctId ?? undefined, isBot,
  };
  const sessionUpdate = {
    ...(distinctId ? { distinctId } : {}),
    isBot,
    ...(location.country ? { country: location.country } : {}),
    ...(location.region ? { region: location.region } : {}),
    ...(location.city ? { city: location.city } : {}),
  };
  try {
    await prisma.session.upsert({
      where: { id: sessionId },
      create: { ...sessionCreate, ...sessionNetworkCreate } as typeof sessionCreate,
      update: { ...sessionUpdate, ...sessionNetwork } as typeof sessionUpdate,
    });
  } catch (error) {
    if (!isUnknownFieldError(error)) throw error;
    await prisma.session.upsert({
      where: { id: sessionId },
      create: sessionCreate,
      update: sessionUpdate,
    });
  }
  // Upgrade a session that started direct, or before channels
  // existed, when a later touch names a real channel. A session
  // that already has one keeps it, so first arrival wins.
  if (channel.channel !== "Direct") {
    try {
      await (prisma.session as unknown as {
        updateMany: (args: unknown) => Promise<unknown>;
      }).updateMany({
        where: {
          id: sessionId,
          OR: [{ channel: null }, { channel: "Direct" }],
        },
        data: { channel: channel.channel },
      });
    } catch {
      // Channel storage is best effort on an older schema.
    }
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

  const eventName = payload.name ? String(payload.name).slice(0, 100) : null;
  const eventType = type === "performance" ? 5 : eventName ? 2 : 1;
  const data = sanitizeReservedEvent(
    eventName, (payload.data || {}) as Record<string, unknown>);
  const timing = sanitizeTiming(payload, (payload.data || {}) as Record<string, unknown>);

  // Stored path: hash routes fold away when the site turned hash
  // routing off, then mask patterns rewrite personal segments.
  let urlPath = rawPath;
  if (config.tracker.hashRouting === false) {
    urlPath = url ? url.pathname : "/";
  }
  urlPath = maskPath(config.tracker.maskPaths, urlPath).slice(0, 500);

  // Stored query: the allowlist from tracker settings decides what
  // survives. UTM and click id reading above already used the full
  // query, so attribution works even when the stored copy is bare.
  let urlQuery: string | null = url && url.search ? url.search.slice(1, 500) : null;
  if (config.tracker.queryParams && url) {
    const kept = new URLSearchParams();
    url.searchParams.forEach((value, key) => {
      if (config.tracker.queryParams?.includes(key.toLowerCase())) {
        kept.append(key, value);
      }
    });
    urlQuery = kept.toString() ? kept.toString().slice(0, 500) : null;
  }

  const eventCreate = {
    websiteId, sessionId, visitId,
    urlPath,
    urlQuery,
    utmSource: query.get("utm_source")
      || (channel.clickId ? channel.source : null),
    utmMedium: query.get("utm_medium")
      || (channel.clickId ? channel.medium : null),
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
  };
  let event: { id: string; urlPath: string | null; hostname: string | null };
  try {
    event = await prisma.websiteEvent.create({
      data: { ...eventCreate, ...timing } as typeof eventCreate,
    });
  } catch (error) {
    if (!isUnknownFieldError(error)) throw error;
    event = await prisma.websiteEvent.create({ data: eventCreate });
  }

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
  if (!isBot) await evaluateNotificationRules(websiteId, {
    eventName: eventName ?? "", path: event.urlPath ?? undefined,
    distinctId: distinctId ?? undefined,
    sessionId,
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
