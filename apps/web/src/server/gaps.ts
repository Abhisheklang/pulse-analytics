import {
  createCipheriv, createDecipheriv, createHash, createHmac,
  randomBytes, timingSafeEqual,
} from "crypto";
import { prisma } from "./db";
import { badRequest, forbidden, notFound, unauthorized } from "./errors";
import { canCreateInTeam, canUpdateEntity, teamRank, teamRoleOf } from "./auth";
import { assertPublicUrl, assertUrlShape } from "./netguard";
import { audit, parseCsv, uuidFromString } from "./wave5";
import { appSecret } from "./app-secret";
import { buildSandboxSql, SqlSandboxError } from "./sql-sandbox";
import { deliver } from "./pulse";
import { localeForWebsite, mt } from "./mail-i18n";
import {
  sendWebPush, truncateUtf8, validatePushSubscription, vapidPublicKey,
  type PushSendResult,
} from "./webpush";

// Rival-gap stream B backend (2026-12-16), clean-room original code:
// feature flags with rollout, groups and profile counters, importers,
// event and funnel notification rules, AI generation tracking,
// proof-of-work CAPTCHA, plus site transfer, organisation API keys,
// API usage projection, organisation segments and account time settings.
// Payment-provider revenue sync was excluded by the user and is not here.
//
// Routes live under /api/pulse/websites/[websiteId]/gaps/... (signed in,
// website access checked by websiteRoute, operator actions additionally
// require update rights) and /api/public/gaps/... (tracker-facing:
// flag evaluation, CAPTCHA, group identify, counters, AI ingest with an
// API key). Nothing here evaluates caller-supplied code: templates and
// webhook transforms are data-only substitutions over known variables.

type Body = Record<string, unknown>;
type User = {
  id: string; username: string; role: string;
  authVia?: string; apiKeyId?: string | null; apiKeyScope?: string | null;
};
type Website = { id: string; name: string; userId: string | null; teamId: string | null };

const str = (v: unknown, max = 200) =>
  typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "";
const num = (v: unknown, fallback = 0) => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const isObj = (v: unknown): v is Body => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const asObj = (v: unknown): Body => (isObj(v) ? v : {});
const asArr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

// Bounded plain-object copy for stored JSON: drops functions and deep
// nesting, caps keys and string length so a caller cannot park a huge
// blob in a config column.
export function cleanJson(value: unknown, depth = 0): unknown {
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") return value.slice(0, 1000);
  if (depth > 4) return null;
  if (Array.isArray(value)) return value.slice(0, 100).map((v) => cleanJson(v, depth + 1));
  if (isObj(value)) {
    const out: Body = {};
    for (const [k, v] of Object.entries(value).slice(0, 100)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
      out[k.slice(0, 100)] = cleanJson(v, depth + 1);
    }
    return out;
  }
  return null;
}
const cleanObj = (v: unknown): Body => asObj(cleanJson(v));

// Secret storage: notification channel secrets and custom webhook header
// values are encrypted at rest with AES-256-GCM under a key derived from
// APP_SECRET (same approach as two-factor secrets). Import credentials
// and CAPTCHA secrets are never stored in recoverable form at all:
// import credentials live only for one request, CAPTCHA secrets are
// hashed and shown once.
function secretKey() {
  return createHash("sha256").update(`pulse-gaps:${appSecret()}`).digest();
}
export function encryptGapSecret(plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secretKey(), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [iv.toString("base64"), cipher.getAuthTag().toString("base64"), body.toString("base64")].join(".");
}
export function decryptGapSecret(stored: string | null | undefined): string | null {
  if (!stored) return null;
  try {
    const [iv, tag, body] = stored.split(".");
    const decipher = createDecipheriv("aes-256-gcm", secretKey(), Buffer.from(iv, "base64"));
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(body, "base64")), decipher.final()]).toString("utf8");
  } catch { return null; }
}
const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
const isUuid = (v: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

// Deterministic bucket in [0, 100) for rollout and variant assignment.
// Same subject and flag always land in the same bucket, so raising the
// rollout percentage only ever adds subjects, never removes them.
export function bucketFor(flagKey: string, subjectId: string, salt = "") {
  const hash = createHash("sha256").update(`${flagKey}:${salt}:${subjectId}`).digest();
  return (hash.readUInt32BE(0) % 10000) / 100;
}

// ---------------------------------------------------------------- flags

export type FlagVariant = { key: string; weight: number; value: unknown };
export function parseFlagVariants(raw: unknown): FlagVariant[] {
  return asArr(raw).slice(0, 20).flatMap((entry) => {
    if (!isObj(entry)) return [];
    const key = str(entry.key, 60);
    if (!/^[a-z0-9][a-z0-9-_]*$/i.test(key)) return [];
    return [{ key, weight: clamp(num(entry.weight, 1), 0, 10000), value: cleanJson(entry.value ?? null) }];
  });
}

type TargetRule = {
  attribute: string; operator: string; value: unknown;
  variant?: string; rolloutPercent?: number;
};
export function parseTargeting(raw: unknown): TargetRule[] {
  const ops = ["eq", "neq", "in", "contains", "gt", "lt", "exists"];
  return asArr(raw).slice(0, 50).flatMap((entry) => {
    if (!isObj(entry)) return [];
    const attribute = str(entry.attribute, 80);
    const operator = str(entry.operator, 20) || "eq";
    if (!attribute || !ops.includes(operator)) return [];
    const rule: TargetRule = { attribute, operator, value: cleanJson(entry.value ?? null) };
    if (str(entry.variant, 60)) rule.variant = str(entry.variant, 60);
    if (entry.rolloutPercent !== undefined) {
      rule.rolloutPercent = clamp(num(entry.rolloutPercent), 0, 100);
    }
    return [rule];
  });
}

function ruleMatches(rule: TargetRule, context: Body) {
  const actual = context[rule.attribute];
  switch (rule.operator) {
    case "exists": return actual !== undefined && actual !== null && actual !== "";
    case "eq": return String(actual ?? "") === String(rule.value ?? "");
    case "neq": return String(actual ?? "") !== String(rule.value ?? "");
    case "in": return asArr(rule.value).map(String).includes(String(actual ?? ""));
    case "contains": return String(actual ?? "").toLowerCase()
      .includes(String(rule.value ?? "").toLowerCase());
    case "gt": return num(actual, NaN) > num(rule.value, NaN);
    case "lt": return num(actual, NaN) < num(rule.value, NaN);
    default: return false;
  }
}

type FlagRow = {
  id: string; websiteId: string; key: string; name: string;
  description: string | null; enabled: boolean; rolloutPercent: number;
  variants: unknown; targeting: unknown; remoteConfig: unknown;
  conversionEvent: string | null; createdAt: Date; updatedAt: Date;
};

// Pure evaluation, shared by the public endpoint, the signed-in server
// evaluation endpoint and tests. Targeting rules are checked in order;
// the first matching rule may pin a variant or override the rollout.
export function evaluateFlag(flag: FlagRow, subjectId: string, context: Body = {}) {
  const variants = parseFlagVariants(flag.variants);
  const fallback = variants[0]?.key || "control";
  if (!flag.enabled) {
    return { key: flag.key, enabled: false, variant: fallback, value: null, reason: "flag-off" };
  }
  let rollout = clamp(flag.rolloutPercent, 0, 100);
  let pinned: string | null = null;
  let reason = "rollout";
  for (const rule of parseTargeting(flag.targeting)) {
    if (!ruleMatches(rule, context)) continue;
    reason = "targeting";
    if (rule.variant) pinned = rule.variant;
    if (rule.rolloutPercent !== undefined) rollout = rule.rolloutPercent;
    break;
  }
  const bucket = bucketFor(flag.key, subjectId);
  if (!pinned && bucket >= rollout) {
    return { key: flag.key, enabled: false, variant: fallback, value: null, reason: "outside-rollout", bucket };
  }
  let variant = pinned || fallback;
  if (!pinned && variants.length > 1) {
    const total = variants.reduce((sum, v) => sum + v.weight, 0) || variants.length;
    let point = (bucketFor(flag.key, subjectId, "variant") / 100) * total;
    for (const v of variants) {
      point -= v.weight || 0;
      if (point < 0) { variant = v.key; break; }
    }
  }
  const chosen = variants.find((v) => v.key === variant);
  const config = asObj(flag.remoteConfig);
  const value = chosen && chosen.value !== null && chosen.value !== undefined
    ? chosen.value
    : (config[variant] !== undefined ? config[variant] : config);
  return { key: flag.key, enabled: true, variant, value: cleanJson(value), reason, bucket };
}

// Wilson score interval plus a two-proportion z-test against the first
// variant, so a flag page can show conversion confidence honestly
// instead of a bare percentage on three exposures.
export function flagConfidence(rows: { variant: string; exposures: number; conversions: number }[]) {
  const z = 1.96;
  const withInterval = rows.map((row) => {
    const n = row.exposures;
    const p = n ? row.conversions / n : 0;
    const denom = 1 + (z * z) / Math.max(n, 1);
    const centre = (p + (z * z) / (2 * Math.max(n, 1))) / denom;
    const spread = (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * Math.max(n, 1))) / Math.max(n, 1))) / denom;
    return {
      ...row, rate: p,
      intervalLow: n ? clamp(centre - spread, 0, 1) : 0,
      intervalHigh: n ? clamp(centre + spread, 0, 1) : 0,
      confidenceVsControl: null as number | null,
    };
  });
  const control = withInterval[0];
  for (const row of withInterval.slice(1)) {
    if (!control || !control.exposures || !row.exposures) continue;
    const pooled = (control.conversions + row.conversions) / (control.exposures + row.exposures);
    const se = Math.sqrt(pooled * (1 - pooled) * (1 / control.exposures + 1 / row.exposures));
    if (!se) continue;
    const zScore = Math.abs(row.rate - control.rate) / se;
    // Normal CDF approximation for the two-sided confidence level.
    const t = 1 / (1 + 0.2316419 * zScore);
    const cdf = 1 - Math.exp(-(zScore * zScore) / 2) / Math.sqrt(2 * Math.PI)
      * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    row.confidenceVsControl = clamp((2 * cdf - 1) * 100, 0, 100);
  }
  return withInterval;
}

async function flagStats(flag: FlagRow) {
  const exposures = await prisma.pulseFlagExposure.findMany({
    where: { flagId: flag.id }, select: { variant: true, converted: true, subjectId: true },
    take: 50000,
  });
  // Conversions also count when the conversion event was tracked for the
  // same distinct id, so callers do not have to report them twice.
  const convertedSubjects = new Set(
    exposures.filter((e) => e.converted).map((e) => e.subjectId),
  );
  if (flag.conversionEvent && exposures.length) {
    const sessions = await prisma.session.findMany({
      where: { websiteId: flag.websiteId, distinctId: { in: exposures.map((e) => e.subjectId).slice(0, 5000) } },
      select: { id: true, distinctId: true }, take: 10000,
    });
    if (sessions.length) {
      const hits = await prisma.websiteEvent.findMany({
        where: {
          websiteId: flag.websiteId, eventName: flag.conversionEvent,
          sessionId: { in: sessions.map((s) => s.id) },
        },
        select: { sessionId: true }, take: 10000,
      });
      const hitSessions = new Set(hits.map((h) => h.sessionId));
      for (const s of sessions) {
        if (s.distinctId && hitSessions.has(s.id)) convertedSubjects.add(s.distinctId);
      }
    }
  }
  const byVariant = new Map<string, { variant: string; exposures: number; conversions: number }>();
  for (const variant of parseFlagVariants(flag.variants)) {
    byVariant.set(variant.key, { variant: variant.key, exposures: 0, conversions: 0 });
  }
  for (const e of exposures) {
    const row = byVariant.get(e.variant) || { variant: e.variant, exposures: 0, conversions: 0 };
    row.exposures += 1;
    if (convertedSubjects.has(e.subjectId)) row.conversions += 1;
    byVariant.set(e.variant, row);
  }
  return flagConfidence([...byVariant.values()]);
}

const presentFlag = (flag: FlagRow) => ({
  id: flag.id, key: flag.key, name: flag.name, description: flag.description,
  enabled: flag.enabled, rolloutPercent: flag.rolloutPercent,
  variants: parseFlagVariants(flag.variants), targeting: parseTargeting(flag.targeting),
  remoteConfig: cleanObj(flag.remoteConfig), conversionEvent: flag.conversionEvent,
  createdAt: flag.createdAt.toISOString(), updatedAt: flag.updatedAt.toISOString(),
});

async function recordExposure(websiteId: string, flag: FlagRow, subjectId: string,
  result: ReturnType<typeof evaluateFlag>, properties: Body) {
  if (!result.enabled) return;
  await prisma.pulseFlagExposure.upsert({
    where: { flagId_subjectId: { flagId: flag.id, subjectId } },
    create: {
      websiteId, flagId: flag.id, flagKey: flag.key, subjectId,
      variant: result.variant, properties: cleanObj(properties) as object,
    },
    update: {},
  }).catch((error) => console.error("Flag exposure record failed", error));
}

export async function evaluateFlagsForSubject(websiteId: string, subjectId: string,
  context: Body, keys?: string[], record = true) {
  const flags = await prisma.pulseFeatureFlag.findMany({
    where: { websiteId, ...(keys?.length ? { key: { in: keys.slice(0, 100) } } : {}) },
    orderBy: { key: "asc" }, take: 200,
  });
  const results = [];
  for (const flag of flags) {
    const result = evaluateFlag(flag, subjectId, context);
    if (record) await recordExposure(websiteId, flag, subjectId, result, context);
    results.push(result);
  }
  return results;
}

// --------------------------------------------------------------- groups

const presentGroup = (g: {
  id: string; groupType: string; groupKey: string; name: string | null;
  properties: unknown; createdAt: Date; updatedAt: Date;
}, memberCount?: number) => ({
  id: g.id, groupType: g.groupType, groupKey: g.groupKey, name: g.name,
  properties: cleanObj(g.properties),
  ...(memberCount === undefined ? {} : { memberCount }),
  createdAt: g.createdAt.toISOString(), updatedAt: g.updatedAt.toISOString(),
});

export async function assignGroupMember(websiteId: string, input: Body, options: { publicCaller?: boolean } = {}) {
  const groupType = str(input.groupType, 60) || "company";
  const groupKey = str(input.groupKey, 200);
  const distinctId = str(input.distinctId, 200);
  if (!groupKey || !distinctId) throw badRequest("Add a group key and a distinct id");
  const group = await prisma.pulseGroup.upsert({
    where: { websiteId_groupType_groupKey: { websiteId, groupType, groupKey } },
    create: {
      websiteId, groupType, groupKey,
      name: str(input.name, 200) || null, properties: cleanObj(input.properties) as object,
    },
    // Public tracker callers may create a group and join it, but never
    // overwrite properties an operator or an earlier identify stored.
    update: options.publicCaller ? {} : {
      ...(input.name !== undefined ? { name: str(input.name, 200) || null } : {}),
      ...(input.properties !== undefined
        ? { properties: cleanObj(input.properties) as object } : {}),
    },
  });
  const member = await prisma.pulseGroupMember.upsert({
    where: { groupId_distinctId: { groupId: group.id, distinctId } },
    create: {
      websiteId, groupId: group.id, distinctId,
      properties: cleanObj(input.memberProperties) as object,
    },
    update: !options.publicCaller && input.memberProperties !== undefined
      ? { properties: cleanObj(input.memberProperties) as object } : {},
  });
  return { group: presentGroup(group), member: { id: member.id, distinctId, joinedAt: member.joinedAt.toISOString() } };
}

async function memberDistinctIds(websiteId: string, groupId: string) {
  const rows = await prisma.pulseGroupMember.findMany({
    where: { websiteId, groupId }, select: { distinctId: true }, take: 10000,
  });
  return rows.map((r) => r.distinctId);
}

// Events for a set of distinct ids, through their sessions. Bounded so a
// huge group cannot turn a summary into a full table scan in memory.
async function eventsForDistinctIds(websiteId: string, distinctIds: string[], days: number) {
  if (!distinctIds.length) return [];
  const sessions = await prisma.session.findMany({
    where: { websiteId, distinctId: { in: distinctIds.slice(0, 5000) } },
    select: { id: true, distinctId: true }, take: 10000,
  });
  if (!sessions.length) return [];
  const bySession = new Map(sessions.map((s) => [s.id, s.distinctId || ""]));
  const events = await prisma.websiteEvent.findMany({
    where: {
      websiteId, sessionId: { in: sessions.map((s) => s.id) },
      createdAt: { gte: new Date(Date.now() - days * 86400000) },
    },
    select: { sessionId: true, eventName: true, eventType: true, urlPath: true, createdAt: true },
    orderBy: { createdAt: "asc" }, take: 50000,
  });
  return events.map((e) => ({ ...e, distinctId: bySession.get(e.sessionId) || "" }));
}

async function groupSummaries(websiteId: string, groupId: string, steps: string[], days: number) {
  const distinctIds = await memberDistinctIds(websiteId, groupId);
  const events = await eventsForDistinctIds(websiteId, distinctIds, days);
  const active = new Set(events.map((e) => e.distinctId));
  const active7 = new Set(events
    .filter((e) => e.createdAt.getTime() > Date.now() - 7 * 86400000)
    .map((e) => e.distinctId));
  // Funnel: a member reaches a step when the step events appear in order
  // in their own event stream.
  const funnel = steps.map((step) => ({ step, members: 0 }));
  if (steps.length) {
    const byMember = new Map<string, string[]>();
    for (const e of events) {
      if (!e.eventName) continue;
      const list = byMember.get(e.distinctId) || [];
      list.push(e.eventName);
      byMember.set(e.distinctId, list);
    }
    for (const names of byMember.values()) {
      let at = 0;
      for (const name of names) {
        if (name === steps[at]) { funnel[at].members += 1; at += 1; if (at >= steps.length) break; }
      }
    }
  }
  // Retention: members active in the first half of the window who were
  // also active in the second half.
  const mid = Date.now() - (days / 2) * 86400000;
  const firstHalf = new Set(events.filter((e) => e.createdAt.getTime() < mid).map((e) => e.distinctId));
  const secondHalf = new Set(events.filter((e) => e.createdAt.getTime() >= mid).map((e) => e.distinctId));
  const retained = [...firstHalf].filter((id) => secondHalf.has(id)).length;
  return {
    memberCount: distinctIds.length,
    activeMembers: active.size,
    activeLast7Days: active7.size,
    events: events.length,
    funnel,
    retention: {
      windowDays: days,
      firstHalfMembers: firstHalf.size,
      retainedMembers: retained,
      rate: firstHalf.size ? retained / firstHalf.size : 0,
    },
  };
}

export async function adjustCounter(websiteId: string, input: Body) {
  const distinctId = str(input.distinctId, 200);
  const key = str(input.key, 100);
  if (!distinctId || !key) throw badRequest("Add a distinct id and a counter key");
  const mode = str(input.mode, 20) || "increment";
  const amount = clamp(num(input.amount, 1), -1000000, 1000000);
  const existing = await prisma.pulseProfileCounter.findUnique({
    where: { websiteId_distinctId_key: { websiteId, distinctId, key } },
  });
  const next = mode === "set" ? amount
    : mode === "decrement" ? (existing?.value || 0) - Math.abs(amount)
    : (existing?.value || 0) + amount;
  const row = await prisma.pulseProfileCounter.upsert({
    where: { websiteId_distinctId_key: { websiteId, distinctId, key } },
    create: { websiteId, distinctId, key, value: next },
    update: { value: next },
  });
  return { distinctId, key, value: row.value };
}

// ------------------------------------------------------------ importers

export type ImportedEvent = {
  timestamp: string; eventName: string | null; path: string | null;
  distinctId: string | null; referrerDomain: string | null;
  browser: string | null; os: string | null; device: string | null;
  country: string | null; title: string | null; hostname: string | null;
  externalId: string | null; properties: Body;
};

const pick = (obj: Body, names: string[]) => {
  for (const name of names) {
    if (obj[name] !== undefined && obj[name] !== null && obj[name] !== "") return obj[name];
  }
  return undefined;
};
const pickStr = (obj: Body, names: string[], max = 500) => {
  const v = pick(obj, names);
  return v === undefined ? null : str(String(v), max) || null;
};
function parseTime(value: unknown): Date | null {
  if (typeof value === "number" && value > 0) {
    // Seconds or milliseconds since the epoch, by magnitude.
    const ms = value < 100000000000 ? value * 1000 : value;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof value === "string" && value.trim()) {
    const numeric = Number(value);
    if (/^\d+(\.\d+)?$/.test(value.trim()) && numeric > 100000000) return parseTime(numeric);
    const date = new Date(value.replace(" ", "T"));
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}
function pathOf(value: unknown): { path: string | null; hostname: string | null } {
  const raw = str(String(value ?? ""), 1000);
  if (!raw) return { path: null, hostname: null };
  try {
    const url = new URL(raw);
    return { path: url.pathname.slice(0, 500), hostname: url.hostname.slice(0, 200) };
  } catch {
    return { path: (raw.startsWith("/") ? raw : `/${raw}`).split("?")[0].slice(0, 500), hostname: null };
  }
}
function domainOf(value: unknown) {
  const raw = str(String(value ?? ""), 500);
  if (!raw) return null;
  try { return new URL(raw).hostname.slice(0, 200); } catch { return raw.slice(0, 200); }
}

function normaliseRow(source: string, row: Body): ImportedEvent | null {
  const props = asObj(pick(row, ["properties", "event_properties", "eventProperties", "props"]));
  const merged: Body = { ...props, ...row };
  const time = parseTime(pick(merged, [
    "time", "timestamp", "event_time", "eventTime", "date", "added_date",
    "created_at", "datetime", "ts",
  ]));
  if (!time || time.getTime() > Date.now() + 86400000) return null;
  const rawEvent = pickStr(merged, ["event", "event_type", "eventType", "event_name", "eventName", "name"], 200);
  const pageviewNames = ["$pageview", "pageview", "page_view", "Pageview", "$mp_web_page_view"];
  const isPageview = !rawEvent || pageviewNames.includes(rawEvent);
  const urlValue = pick(merged, [
    "$current_url", "current_url", "url", "page_url", "page", "path", "pathname", "page_path",
  ]);
  const { path, hostname } = pathOf(urlValue);
  if (isPageview && !path) return null;
  const properties: Body = {};
  for (const [k, v] of Object.entries(props).slice(0, 50)) {
    if (k.startsWith("$")) continue;
    if (["string", "number", "boolean"].includes(typeof v)) properties[k.slice(0, 100)] = v;
  }
  return {
    timestamp: time.toISOString(),
    eventName: isPageview ? null : rawEvent,
    path: path || "/",
    distinctId: pickStr(merged, [
      "distinct_id", "distinctId", "user_id", "userId", "device_id", "deviceId", "visitor", "visitor_id",
    ], 200),
    referrerDomain: domainOf(pick(merged, ["$referrer", "referrer", "referer", "referrer_domain", "source"])),
    browser: pickStr(merged, ["$browser", "browser", "browser_name"], 100),
    os: pickStr(merged, ["$os", "os", "operating_system", "platform"], 100),
    device: pickStr(merged, ["$device", "device", "device_type", "deviceType"], 100),
    country: pickStr(merged, ["$country_code", "country", "country_code", "mp_country_code"], 10),
    title: pickStr(merged, ["$title", "title", "page_title"], 300),
    hostname: pickStr(merged, ["hostname", "host", "$host"], 200) || hostname,
    externalId: pickStr(merged, ["$insert_id", "insert_id", "uuid", "event_id", "id"], 200),
    properties,
  };
}

// File formats: Mixpanel and Amplitude exports arrive as JSON lines, a
// JSON array or CSV; Simple Analytics and Fathom exports are CSV (Simple
// Analytics also offers JSON). All of them land in the same normaliser,
// keyed on each format's documented field names. Credentials are not
// part of a file import at all.
export function parseImportText(source: string, text: string): { rows: Body[]; format: string } {
  const trimmed = text.replace(/^\uFEFF/, "").trim();
  if (!trimmed) throw badRequest("The import is empty");
  if (trimmed.startsWith("[")) {
    let parsed: unknown;
    try { parsed = JSON.parse(trimmed); } catch { throw badRequest("That JSON array could not be read"); }
    const rows = asArr(parsed).filter(isObj);
    return { rows, format: "json-array" };
  }
  if (trimmed.startsWith("{")) {
    const rows: Body[] = [];
    for (const line of trimmed.split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        const parsed = JSON.parse(line) as unknown;
        if (isObj(parsed)) rows.push(parsed);
      } catch { throw badRequest("One JSON line could not be read. Check the export file."); }
      if (rows.length > 20000) throw badRequest("Import at most 20,000 rows at a time");
    }
    return { rows, format: "json-lines" };
  }
  let table: string[][];
  try { table = parseCsv(trimmed); } catch { throw badRequest("The CSV has an unterminated quoted field"); }
  if (table.length < 2) throw badRequest("The CSV needs a header row and at least one data row");
  if (table.length > 20001) throw badRequest("Import at most 20,000 rows at a time");
  const headers = table[0].map((h) => h.trim());
  const rows = table.slice(1).map((cells) => {
    const row: Body = {};
    headers.forEach((header, i) => { if (header) row[header] = cells[i] ?? ""; });
    // Amplitude and Mixpanel CSV exports flatten properties into columns;
    // keep unknown columns as event properties.
    const known = new Set([
      "event", "event_type", "time", "timestamp", "event_time", "date", "added_date",
      "distinct_id", "user_id", "device_id", "url", "path", "pathname", "referrer",
      "browser", "os", "device", "country", "country_code", "title", "hostname",
    ]);
    const props: Body = {};
    for (const [k, v] of Object.entries(row)) {
      if (!known.has(k.toLowerCase()) && v !== "") props[k] = v;
    }
    if (Object.keys(props).length) row.properties = props;
    return row;
  });
  void source;
  return { rows, format: "csv" };
}

export const IMPORT_SOURCES = ["mixpanel", "amplitude", "simple-analytics", "fathom", "bulk"] as const;

async function writeImportedEvents(websiteId: string, source: string, events: ImportedEvent[]) {
  let imported = 0;
  let skipped = 0;
  const errors: { row: number; reason: string }[] = [];
  const occurrences = new Map<string, number>();
  const sessions = new Map<string, Body>();
  const eventRows: Body[] = [];
  const dataRows: Body[] = [];
  events.forEach((event, index) => {
    const identity = event.externalId
      ? `${source}:${event.externalId}`
      : `${source}:${JSON.stringify([event.timestamp, event.eventName, event.path, event.distinctId])}`;
    const seen = occurrences.get(identity) || 0;
    occurrences.set(identity, seen + 1);
    const eventId = uuidFromString(`gap-import:${websiteId}:${identity}:${seen}`);
    const sessionKey = `${event.distinctId || "anonymous"}:${event.timestamp.slice(0, 13)}`;
    const sessionId = uuidFromString(`gap-import-session:${websiteId}:${sessionKey}`);
    if (!sessions.has(sessionId)) {
      sessions.set(sessionId, {
        id: sessionId, websiteId, browser: event.browser, os: event.os,
        device: event.device, country: event.country, distinctId: event.distinctId,
        createdAt: new Date(event.timestamp),
      });
    }
    eventRows.push({
      id: eventId, websiteId, sessionId,
      visitId: uuidFromString(`gap-import-visit:${websiteId}:${sessionKey}`),
      urlPath: event.path, referrerDomain: event.referrerDomain,
      pageTitle: event.title, hostname: event.hostname,
      eventType: event.eventName ? 2 : 1, eventName: event.eventName,
      createdAt: new Date(event.timestamp),
    });
    for (const [key, value] of Object.entries(event.properties).slice(0, 30)) {
      dataRows.push({
        websiteId, websiteEventId: eventId, dataKey: key.slice(0, 100),
        ...(typeof value === "number"
          ? { numberValue: value, dataType: 2 }
          : { stringValue: String(value).slice(0, 500), dataType: 1 }),
        createdAt: new Date(event.timestamp),
      });
    }
    void index;
  });
  // Deterministic ids make re-imports and retries idempotent: rows that
  // already exist are skipped by createMany, never duplicated.
  for (let i = 0; i < eventRows.length; i += 500) {
    const chunk = eventRows.slice(i, i + 500);
    const chunkSessions = [...sessions.values()]
      .filter((s) => chunk.some((e) => e.sessionId === s.id));
    await prisma.session.createMany({ data: chunkSessions as never[], skipDuplicates: true });
    const result = await prisma.websiteEvent.createMany({ data: chunk as never[], skipDuplicates: true });
    imported += result.count;
    skipped += chunk.length - result.count;
  }
  if (dataRows.length) {
    // Event data has no natural unique key, so only attach it to events
    // written by this run: check which event ids are new to data rows.
    const eventIds = [...new Set(dataRows.map((d) => String(d.websiteEventId)))];
    const existing = await prisma.eventData.findMany({
      where: { websiteEventId: { in: eventIds.slice(0, 5000) } },
      select: { websiteEventId: true }, take: 5000,
    });
    const hasData = new Set(existing.map((e) => e.websiteEventId));
    const fresh = dataRows.filter((d) => !hasData.has(String(d.websiteEventId)));
    for (let i = 0; i < fresh.length; i += 1000) {
      await prisma.eventData.createMany({ data: fresh.slice(i, i + 1000) as never[] });
    }
  }
  return { imported, skipped, errors };
}

// Fetch an export from a caller-supplied URL with caller-supplied
// credentials. The credential is used for this one request only: it is
// never stored, never logged and never echoed in errors. Every hop is
// checked with the shared SSRF guard and redirects are followed by hand.
async function fetchImportText(fetchSpec: Body): Promise<string> {
  const url = str(fetchSpec.url, 2000);
  if (!url) throw badRequest("Add the export URL to fetch");
  const credential = str(fetchSpec.credential, 2000);
  const authStyle = str(fetchSpec.authStyle, 20) || "bearer";
  let current = url;
  for (let hop = 0; hop < 4; hop++) {
    const checked = await assertPublicUrl(current);
    const headers: Record<string, string> = { accept: "application/json, text/csv, text/plain" };
    if (credential && hop === 0) {
      if (authStyle === "basic") headers.authorization = `Basic ${Buffer.from(credential).toString("base64")}`;
      else if (authStyle === "api-key") headers["x-api-key"] = credential;
      else headers.authorization = `Bearer ${credential}`;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(checked, { headers, redirect: "manual", signal: controller.signal });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        await res.body?.cancel().catch(() => undefined);
        if (!location) throw badRequest("The export URL redirected without a destination");
        current = new URL(location, checked).toString();
        continue;
      }
      if (!res.ok) {
        await res.body?.cancel().catch(() => undefined);
        throw badRequest(`The export fetch answered HTTP ${res.status}. Check the URL and credential.`);
      }
      const text = await res.text();
      if (text.length > 5_000_000) throw badRequest("That export is over 5 MB. Split it and import in parts.");
      return text;
    } finally { clearTimeout(timer); }
  }
  throw badRequest("The export URL redirected too many times");
}

async function runImport(websiteId: string, body: Body, user: User) {
  const source = str(body.source, 40);
  if (!(IMPORT_SOURCES as readonly string[]).includes(source)) {
    throw badRequest("Choose an import source: mixpanel, amplitude, simple-analytics, fathom or bulk");
  }
  const mode = str(body.mode, 20) || "import";
  let rawRows: Body[];
  let format = "bulk-json";
  let fileHash: string | null = null;
  if (source === "bulk") {
    rawRows = asArr(body.events).filter(isObj).slice(0, 20000);
    if (!rawRows.length) throw badRequest("Add events to import");
  } else {
    const text = isObj(body.fetch) ? await fetchImportText(body.fetch) : String(body.text || "");
    if (!text.trim()) throw badRequest("Provide the export file text, or a fetch URL with a credential");
    if (text.length > 5_000_000) throw badRequest("That export is over 5 MB. Split it and import in parts.");
    fileHash = sha256(text);
    const parsed = parseImportText(source, text);
    rawRows = parsed.rows;
    format = parsed.format;
  }
  const events: ImportedEvent[] = [];
  const errors: { row: number; reason: string }[] = [];
  rawRows.forEach((row, index) => {
    const event = normaliseRow(source, row);
    if (event) events.push(event);
    else if (errors.length < 50) errors.push({ row: index + 1, reason: "Missing or unreadable timestamp, or a pageview with no path" });
  });
  const sample = events.slice(0, 5).map((e) => ({
    timestamp: e.timestamp, event: e.eventName, path: e.path, distinctId: e.distinctId,
  }));
  if (mode === "preview") {
    return {
      mode, source, format, rowsTotal: rawRows.length,
      rowsReady: events.length, rowsSkipped: rawRows.length - events.length,
      errors, sample,
    };
  }
  const job = await prisma.pulseImportJob.create({
    data: {
      websiteId, source, status: "running", fileHash,
      rowsTotal: rawRows.length, attempts: 1,
      // Normalised rows only, so a retry needs no credential and no file.
      // Capped: very large imports retry from the file, not the job row.
      payload: { format, events: events.slice(0, 5000) } as object,
    },
  });
  try {
    const result = await writeImportedEvents(websiteId, source, events);
    const done = await prisma.pulseImportJob.update({
      where: { id: job.id },
      data: {
        status: "complete", rowsImported: result.imported,
        rowsSkipped: result.skipped + (rawRows.length - events.length),
        errors: errors as object,
      },
    });
    await audit(user, "gap-import.run", websiteId, { source, jobId: job.id, imported: result.imported });
    return { mode, source, format, job: presentImportJob(done), sample, errors };
  } catch (error) {
    await prisma.pulseImportJob.update({
      where: { id: job.id },
      data: { status: "failed", lastError: "Import failed while writing events" },
    }).catch((updateError) => console.error("Import job failure update failed", updateError));
    throw error;
  }
}

const presentImportJob = (job: {
  id: string; source: string; status: string; fileHash: string | null;
  rowsTotal: number; rowsImported: number; rowsSkipped: number;
  errors: unknown; attempts: number; lastError: string | null;
  createdAt: Date; updatedAt: Date;
}) => ({
  id: job.id, source: job.source, status: job.status,
  fileHash: job.fileHash ? job.fileHash.slice(0, 12) : null,
  rowsTotal: job.rowsTotal, rowsImported: job.rowsImported,
  rowsSkipped: job.rowsSkipped, errors: asArr(job.errors).slice(0, 50),
  attempts: job.attempts, lastError: job.lastError,
  createdAt: job.createdAt.toISOString(), updatedAt: job.updatedAt.toISOString(),
});

async function retryImport(websiteId: string, jobId: string, user: User) {
  const job = isUuid(jobId) ? await prisma.pulseImportJob.findFirst({ where: { id: jobId, websiteId } }) : null;
  if (!job) throw notFound("Import job not found");
  const events = asArr(asObj(job.payload).events).filter(isObj) as unknown as ImportedEvent[];
  if (!events.length) {
    throw badRequest("This job has no stored rows to retry. Run the import again with the file.");
  }
  const result = await writeImportedEvents(websiteId, job.source, events);
  const done = await prisma.pulseImportJob.update({
    where: { id: job.id },
    data: {
      status: "complete", attempts: { increment: 1 },
      rowsImported: job.rowsImported + result.imported,
      rowsSkipped: job.rowsSkipped + result.skipped, lastError: null,
    },
  });
  await audit(user, "gap-import.retry", websiteId, { jobId: job.id, imported: result.imported });
  return { job: presentImportJob(done), imported: result.imported, skipped: result.skipped };
}

// -------------------------------------------------------- notifications

// Templates substitute {{variable}} from a known set only. There is no
// expression language and no code evaluation anywhere in this path.
export const TEMPLATE_VARIABLES = [
  "rule", "website", "event", "path", "distinctId", "count", "steps", "time",
] as const;
export function renderTemplate(template: string, variables: Record<string, string>) {
  return template.slice(0, 2000).replace(/\{\{\s*([a-zA-Z]+)\s*\}\}/g, (whole, name: string) =>
    (TEMPLATE_VARIABLES as readonly string[]).includes(name) ? (variables[name] ?? "") : whole);
}

// Webhook payload transform as data: each output key maps to a template
// string, a literal, or { from: "payload.path" } reading the event
// payload by dotted path. No functions, no evaluation.
export function transformPayload(transform: unknown, variables: Record<string, string>,
  payload: Body): Body {
  const spec = asObj(transform);
  if (!Object.keys(spec).length) return { ...payload };
  const out: Body = {};
  for (const [key, value] of Object.entries(spec).slice(0, 50)) {
    if (typeof value === "string") out[key] = renderTemplate(value, variables);
    else if (isObj(value) && typeof value.from === "string") {
      let cursor: unknown = payload;
      for (const part of value.from.split(".").slice(0, 5)) {
        if (!isObj(cursor) || part === "__proto__" || part === "constructor") { cursor = undefined; break; }
        cursor = cursor[part];
      }
      out[key] = cleanJson(cursor ?? null);
    } else out[key] = cleanJson(value);
  }
  return out;
}

const BLOCKED_HEADERS = new Set([
  "host", "content-length", "connection", "transfer-encoding", "cookie",
]);
export function parseCustomHeaders(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(asObj(raw)).slice(0, 20)) {
    const clean = name.toLowerCase().trim();
    if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(clean) || BLOCKED_HEADERS.has(clean)) {
      throw badRequest(`That custom header name is not allowed: ${name.slice(0, 60)}`);
    }
    out[clean] = String(value).replace(/[\r\n]/g, " ").slice(0, 500);
  }
  return out;
}

type NotificationRuleRow = {
  id: string; websiteId: string; name: string; kind: string;
  eventName: string | null; funnelSteps: unknown; channel: string;
  channelTarget: string | null; secretEncrypted: string | null;
  config: unknown; enabled: boolean; cooldownMinutes: number;
  lastFiredAt: Date | null; createdAt: Date; updatedAt: Date;
};

function presentRule(rule: NotificationRuleRow) {
  const config = asObj(rule.config);
  const subscriptions = asArr(config.subscriptions);
  const { subscriptions: _hidden, ...rest } = config;
  return {
    id: rule.id, name: rule.name, kind: rule.kind, eventName: rule.eventName,
    funnelSteps: asArr(rule.funnelSteps).map(String),
    channel: rule.channel, channelTarget: rule.channelTarget,
    hasSecret: Boolean(rule.secretEncrypted),
    hasCustomHeaders: Boolean(config.headersEncrypted),
    config: cleanObj({ ...rest, headersEncrypted: undefined }),
    pushSubscriptions: subscriptions.length,
    enabled: rule.enabled, cooldownMinutes: rule.cooldownMinutes,
    lastFiredAt: rule.lastFiredAt?.toISOString() || null,
    createdAt: rule.createdAt.toISOString(), updatedAt: rule.updatedAt.toISOString(),
  };
}

function ruleInput(body: Body, existing?: NotificationRuleRow) {
  const kind = str(body.kind, 20) || existing?.kind || "event";
  if (!["event", "funnel"].includes(kind)) throw badRequest("Choose an event or funnel rule");
  const channel = str(body.channel, 20) || existing?.channel || "webhook";
  if (!["webhook", "webpush", "email", "slack", "discord", "telegram"].includes(channel)) {
    throw badRequest("Choose a delivery channel");
  }
  const eventName = body.eventName !== undefined ? str(body.eventName, 200) || null
    : existing?.eventName ?? null;
  const funnelSteps = body.funnelSteps !== undefined
    ? asArr(body.funnelSteps).map((s) => str(s, 200)).filter(Boolean).slice(0, 10)
    : asArr(existing?.funnelSteps).map(String);
  if (kind === "event" && !eventName) throw badRequest("Add the event name that fires this rule");
  if (kind === "funnel" && funnelSteps.length < 2) {
    throw badRequest("A funnel rule needs at least two steps");
  }
  const channelTarget = body.channelTarget !== undefined
    ? str(body.channelTarget, 500) || null : existing?.channelTarget ?? null;
  if (channel !== "webpush" && !channelTarget) throw badRequest("Add where this should be delivered");
  if (["webhook", "slack", "discord"].includes(channel) && channelTarget) {
    assertUrlShape(channelTarget);
  }
  if (channel === "email" && channelTarget && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(channelTarget)) {
    throw badRequest("That email address does not look right");
  }
  const config: Body = { ...asObj(existing?.config) };
  if (body.template !== undefined) config.template = str(body.template, 2000);
  if (body.transform !== undefined) config.transform = cleanObj(body.transform);
  if (body.customHeaders !== undefined) {
    const headers = parseCustomHeaders(body.customHeaders);
    config.headersEncrypted = Object.keys(headers).length
      ? encryptGapSecret(JSON.stringify(headers)) : undefined;
  }
  let secretEncrypted = existing?.secretEncrypted ?? null;
  if (body.channelSecret !== undefined) {
    const secret = str(body.channelSecret, 500);
    secretEncrypted = secret ? encryptGapSecret(secret) : null;
  }
  if (channel === "telegram" && !secretEncrypted) {
    throw badRequest("Telegram needs the bot token as the channel secret");
  }
  return {
    name: str(body.name, 120) || existing?.name || "Notification rule",
    kind, eventName, funnelSteps: funnelSteps as object, channel, channelTarget,
    secretEncrypted, config: config as object,
    enabled: body.enabled !== undefined ? Boolean(body.enabled) : existing?.enabled ?? true,
    cooldownMinutes: clamp(Math.round(num(body.cooldownMinutes, existing?.cooldownMinutes ?? 0)), 0, 10080),
  };
}

async function fireRule(rule: NotificationRuleRow, websiteName: string, event: {
  eventName: string; path?: string | null; distinctId?: string | null; count?: number;
}) {
  const config = asObj(rule.config);
  const variables: Record<string, string> = {
    rule: rule.name, website: websiteName, event: event.eventName,
    path: event.path || "", distinctId: event.distinctId || "",
    count: String(event.count ?? 1),
    steps: asArr(rule.funnelSteps).map(String).join(" -> "),
    time: new Date().toISOString(),
  };
  const template = str(config.template, 2000)
    || (rule.kind === "funnel"
      ? "Funnel completed on {{website}}: {{steps}}"
      : "{{event}} happened on {{website}}");
  const message = renderTemplate(template, variables);
  const payload: Body = {
    rule: rule.name, kind: rule.kind, website: websiteName,
    event: event.eventName, path: event.path || null,
    distinctId: event.distinctId || null, message, time: variables.time,
  };
  let delivered = false;
  let status = "not-sent";
  try {
    if (rule.channel === "webhook" && rule.channelTarget) {
      const headers: Record<string, string> = { "content-type": "application/json" };
      const storedHeaders = decryptGapSecret(str(config.headersEncrypted, 4000));
      if (storedHeaders) Object.assign(headers, parseCustomHeaders(JSON.parse(storedHeaders)));
      const secret = decryptGapSecret(rule.secretEncrypted);
      const out = transformPayload(config.transform, variables, payload);
      const bodyText = JSON.stringify(out);
      if (secret) {
        headers["x-pulse-signature"] =
          `sha256=${createHmac("sha256", secret).update(bodyText).digest("hex")}`;
      }
      const checked = await assertPublicUrl(rule.channelTarget);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      try {
        const res = await fetch(checked, {
          method: "POST", headers, body: bodyText, redirect: "manual", signal: controller.signal,
        });
        await res.body?.cancel().catch(() => undefined);
        delivered = res.status >= 200 && res.status < 300;
        status = `HTTP ${res.status}`;
      } finally { clearTimeout(timer); }
    } else if (rule.channel === "webpush") {
      const subscriptions = asArr(config.subscriptions).filter(isObj);
      if (!subscriptions.length) {
        status = "no push subscriptions stored for this rule";
      } else {
        // Byte budgets, not character counts, so multibyte text keeps
        // the JSON payload inside one encrypted push record.
        const pushPayload = JSON.stringify({
          title: truncateUtf8(rule.name, 200),
          body: truncateUtf8(message, 2500),
          url: event.path || "/",
        });
        const attempted = subscriptions.slice(0, 50);
        const results: PushSendResult[] = [];
        for (const sub of attempted) {
          results.push(await sendWebPush(sub, pushPayload));
        }
        delivered = results.some((r) => r.delivered);
        status = results.map((r) => r.status).join("; ").slice(0, 300);
        // Dead subscriptions (push service 404 or 410, or a stored
        // subscription that no longer validates) are removed so the
        // rule stops retrying them on every fire.
        const dead = new Set(attempted
          .filter((_, i) => results[i].gone)
          .map((sub) => str(sub.endpoint, 2000)));
        if (dead.size) {
          const kept = subscriptions.filter(
            (sub) => !dead.has(str(sub.endpoint, 2000)),
          );
          await prisma.pulseNotificationRule.update({
            where: { id: rule.id },
            data: { config: { ...config, subscriptions: kept } as object },
          }).catch((error) => console.error("Dead push subscription cleanup failed", error));
          status = `${status}; removed ${dead.size} dead subscription${dead.size === 1 ? "" : "s"}`.slice(0, 300);
        }
      }
    } else if (rule.channelTarget) {
      // A custom template is the owner wording and stays as written.
      // The built-in template reads in the owner language over email.
      let outMessage = message;
      if (rule.channel === "email" && !str(config.template, 2000)) {
        const locale = await localeForWebsite(rule.websiteId);
        outMessage = rule.kind === "funnel"
          ? mt(locale, "Funnel completed on {0}: {1}", [websiteName, variables.steps])
          : mt(locale, "{0} happened on {1}", [event.eventName, websiteName]);
      }
      const result = await deliver(
        rule.channel, rule.channelTarget,
        decryptGapSecret(rule.secretEncrypted), rule.name, outMessage,
      );
      delivered = result.delivered;
      status = result.status;
    }
  } catch (error) {
    status = (error instanceof Error ? error.message : "Delivery failed").slice(0, 200);
  }
  await prisma.pulseNotificationLog.create({
    data: {
      websiteId: rule.websiteId, ruleId: rule.id,
      status, delivered, message: message.slice(0, 1000), payload: payload as object,
    },
  }).catch((error) => console.error("Notification log write failed", error));
  await prisma.pulseNotificationRule.update({
    where: { id: rule.id }, data: { lastFiredAt: new Date() },
  }).catch((error) => console.error("Notification rule update failed", error));
  return { ruleId: rule.id, delivered, status, message };
}

// Called with each tracked event by whoever owns ingestion, and by the
// signed-in evaluate endpoint for a manual check. Event rules fire on a
// name match; funnel rules fire when the session's recent events contain
// the steps in order ending at this event. Cooldown is per rule.
export async function evaluateNotificationRules(websiteId: string, event: {
  eventName: string; path?: string | null; distinctId?: string | null; sessionId?: string | null;
}) {
  const website = await prisma.website.findFirst({
    where: { id: websiteId, deletedAt: null }, select: { name: true },
  });
  if (!website) return [];
  const rules = await prisma.pulseNotificationRule.findMany({
    where: { websiteId, enabled: true }, take: 100,
  });
  const fired = [];
  for (const rule of rules) {
    if (rule.cooldownMinutes > 0 && rule.lastFiredAt
      && Date.now() - rule.lastFiredAt.getTime() < rule.cooldownMinutes * 60000) continue;
    if (rule.kind === "event") {
      if (rule.eventName !== event.eventName) continue;
    } else {
      const steps = asArr(rule.funnelSteps).map(String);
      if (!steps.length || steps[steps.length - 1] !== event.eventName) continue;
      if (!event.sessionId) continue;
      const recent = await prisma.websiteEvent.findMany({
        where: { websiteId, sessionId: event.sessionId, eventType: 2 },
        orderBy: { createdAt: "desc" }, take: 100, select: { eventName: true },
      });
      const names = recent.map((r) => r.eventName || "").reverse();
      let at = 0;
      for (const name of names) if (name === steps[at]) at += 1;
      if (at < steps.length) continue;
    }
    fired.push(await fireRule(rule, website.name, event));
  }
  return fired;
}

// ------------------------------------------------------ AI observability

// Rough list prices per million tokens, used only when the caller does
// not send a cost. Marked estimated in the stats response.
const MODEL_PRICES: { prefix: string; input: number; output: number }[] = [
  { prefix: "gpt-4o-mini", input: 0.15, output: 0.6 },
  { prefix: "gpt-4o", input: 2.5, output: 10 },
  { prefix: "gpt-4.1-mini", input: 0.4, output: 1.6 },
  { prefix: "gpt-4.1", input: 2, output: 8 },
  { prefix: "o4-mini", input: 1.1, output: 4.4 },
  { prefix: "claude-sonnet", input: 3, output: 15 },
  { prefix: "claude-haiku", input: 0.8, output: 4 },
  { prefix: "claude-opus", input: 15, output: 75 },
  { prefix: "gemini-2.5-flash", input: 0.3, output: 2.5 },
  { prefix: "gemini-2.5-pro", input: 1.25, output: 10 },
];
export function estimateAiCost(model: string, promptTokens: number, completionTokens: number) {
  const price = MODEL_PRICES.find((p) => model.toLowerCase().startsWith(p.prefix));
  if (!price) return 0;
  return (promptTokens * price.input + completionTokens * price.output) / 1_000_000;
}

export async function recordAiGeneration(websiteId: string, body: Body) {
  const model = str(body.model, 120);
  if (!model) throw badRequest("Add the model name");
  const promptTokens = clamp(Math.round(num(body.promptTokens ?? body.inputTokens)), 0, 100_000_000);
  const completionTokens = clamp(Math.round(num(body.completionTokens ?? body.outputTokens)), 0, 100_000_000);
  const totalTokens = clamp(
    Math.round(num(body.totalTokens, promptTokens + completionTokens)), 0, 200_000_000,
  );
  const status = str(body.status, 20) || (body.error ? "error" : "ok");
  if (!["ok", "error"].includes(status)) throw badRequest("Status is ok or error");
  const costUsd = body.costUsd !== undefined
    ? clamp(num(body.costUsd), 0, 1_000_000)
    : estimateAiCost(model, promptTokens, completionTokens);
  const row = await prisma.pulseAiGeneration.create({
    data: {
      websiteId, model,
      provider: str(body.provider, 60) || null,
      distinctId: str(body.distinctId, 200) || null,
      sessionId: str(body.sessionId, 200) || null,
      promptTokens, completionTokens, totalTokens, costUsd,
      latencyMs: body.latencyMs !== undefined
        ? clamp(Math.round(num(body.latencyMs)), 0, 3_600_000) : null,
      status, error: str(body.error, 500) || null,
      traceId: str(body.traceId, 200) || null,
      properties: cleanObj(body.properties) as object,
    },
  });
  return { id: row.id, model: row.model, totalTokens: row.totalTokens, costUsd: row.costUsd, status: row.status };
}

async function aiStats(websiteId: string, days: number) {
  const since = new Date(Date.now() - days * 86400000);
  const rows = await prisma.pulseAiGeneration.findMany({
    where: { websiteId, createdAt: { gte: since } },
    orderBy: { createdAt: "desc" }, take: 20000,
  });
  const byModel = new Map<string, {
    model: string; generations: number; errors: number; promptTokens: number;
    completionTokens: number; totalTokens: number; costUsd: number; latencies: number[];
  }>();
  const byDay = new Map<string, { date: string; generations: number; totalTokens: number; costUsd: number; errors: number }>();
  for (const row of rows) {
    const m = byModel.get(row.model) || {
      model: row.model, generations: 0, errors: 0, promptTokens: 0,
      completionTokens: 0, totalTokens: 0, costUsd: 0, latencies: [],
    };
    m.generations += 1;
    if (row.status === "error") m.errors += 1;
    m.promptTokens += row.promptTokens;
    m.completionTokens += row.completionTokens;
    m.totalTokens += row.totalTokens;
    m.costUsd += row.costUsd;
    if (row.latencyMs !== null) m.latencies.push(row.latencyMs);
    byModel.set(row.model, m);
    const date = row.createdAt.toISOString().slice(0, 10);
    const d = byDay.get(date) || { date, generations: 0, totalTokens: 0, costUsd: 0, errors: 0 };
    d.generations += 1; d.totalTokens += row.totalTokens; d.costUsd += row.costUsd;
    if (row.status === "error") d.errors += 1;
    byDay.set(date, d);
  }
  const percentile = (values: number[], p: number) => {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  };
  const models = [...byModel.values()].map(({ latencies, ...m }) => ({
    ...m,
    errorRate: m.generations ? m.errors / m.generations : 0,
    avgLatencyMs: latencies.length
      ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null,
    p95LatencyMs: percentile(latencies, 0.95),
  })).sort((a, b) => b.costUsd - a.costUsd);
  return {
    days, costEstimated: true,
    totals: {
      generations: rows.length,
      errors: rows.filter((r) => r.status === "error").length,
      totalTokens: rows.reduce((s, r) => s + r.totalTokens, 0),
      costUsd: rows.reduce((s, r) => s + r.costUsd, 0),
    },
    models,
    byDay: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)),
    recent: rows.slice(0, 50).map((r) => ({
      id: r.id, model: r.model, provider: r.provider, distinctId: r.distinctId,
      promptTokens: r.promptTokens, completionTokens: r.completionTokens,
      totalTokens: r.totalTokens, costUsd: r.costUsd, latencyMs: r.latencyMs,
      status: r.status, error: r.error, traceId: r.traceId,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

// --------------------------------------------------------------- CAPTCHA

// Proof-of-work challenge: the client finds a nonce so that
// sha256(challenge + ":" + nonce) starts with `difficulty` zero bits.
// Challenges are single-use and expire in five minutes. A solved
// challenge returns a signed token the site's server verifies with the
// project secret, the usual siteverify shape.
export function leadingZeroBits(hex: string) {
  let bits = 0;
  for (const ch of hex) {
    const value = parseInt(ch, 16);
    if (value === 0) { bits += 4; continue; }
    bits += value < 2 ? 3 : value < 4 ? 2 : value < 8 ? 1 : 0;
    break;
  }
  return bits;
}
export function powValid(challenge: string, nonce: string, difficulty: number) {
  return leadingZeroBits(sha256(`${challenge}:${nonce}`)) >= difficulty;
}

function captchaToken(projectId: string, challengeId: string) {
  const body = Buffer.from(JSON.stringify({
    p: projectId, c: challengeId, exp: Math.floor(Date.now() / 1000) + 600,
  })).toString("base64url");
  const sig = createHmac("sha256", secretKey()).update(`captcha:${body}`).digest("base64url");
  return `${body}.${sig}`;
}

const presentCaptchaProject = (p: {
  id: string; name: string; siteKey: string; difficulty: number;
  enabled: boolean; allowedOrigins: unknown; createdAt: Date;
}) => ({
  id: p.id, name: p.name, siteKey: p.siteKey, difficulty: p.difficulty,
  enabled: p.enabled, allowedOrigins: asArr(p.allowedOrigins).map(String),
  createdAt: p.createdAt.toISOString(),
});

async function captchaProjectBySiteKey(siteKey: string, origin: string | null) {
  const project = await prisma.pulseCaptchaProject.findUnique({ where: { siteKey } });
  if (!project || !project.enabled) throw notFound("CAPTCHA project not found");
  const allowed = asArr(project.allowedOrigins).map(String);
  if (allowed.length && origin && !allowed.includes(origin)) {
    throw forbidden("This origin is not allowed for that CAPTCHA project");
  }
  return project;
}

async function captchaAnalytics(websiteId: string, days: number) {
  const since = new Date(Date.now() - days * 86400000);
  const rows = await prisma.pulseCaptchaChallenge.findMany({
    where: { websiteId, createdAt: { gte: since } },
    select: { projectId: true, solvedAt: true, expiresAt: true, attempts: true, createdAt: true },
    take: 20000,
  });
  const solved = rows.filter((r) => r.solvedAt);
  const expired = rows.filter((r) => !r.solvedAt && r.expiresAt < new Date());
  const solveMs = solved.map((r) => (r.solvedAt as Date).getTime() - r.createdAt.getTime());
  return {
    days, issued: rows.length, solved: solved.length, expired: expired.length,
    solveRate: rows.length ? solved.length / rows.length : 0,
    avgAttempts: rows.length ? rows.reduce((s, r) => s + r.attempts, 0) / rows.length : 0,
    avgSolveMs: solveMs.length ? Math.round(solveMs.reduce((a, b) => a + b, 0) / solveMs.length) : null,
  };
}

// ------------------------------------------------- small backend items

async function apiUsage(websiteId: string) {
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const [eventsThisMonth, eventsLast30, keys] = await Promise.all([
    prisma.websiteEvent.count({ where: { websiteId, createdAt: { gte: monthStart } } }),
    prisma.websiteEvent.count({
      where: { websiteId, createdAt: { gte: new Date(Date.now() - 30 * 86400000) } },
    }),
    prisma.apiKey.findMany({
      orderBy: { createdAt: "asc" }, take: 100,
      select: {
        id: true, name: true, scope: true, scopes: true, resource: true,
        teamId: true, keyPrefix: true, lastUsedAt: true, createdAt: true, userId: true,
      },
    }),
  ]);
  const daysElapsed = Math.max(1, (now.getTime() - monthStart.getTime()) / 86400000);
  const daysInMonth = (monthEnd.getTime() - monthStart.getTime()) / 86400000;
  const dailyRate = eventsThisMonth / daysElapsed;
  return {
    month: monthStart.toISOString().slice(0, 7),
    eventsThisMonth, eventsLast30Days: eventsLast30,
    dailyRate: Math.round(dailyRate * 100) / 100,
    projectedMonthEnd: Math.round(dailyRate * daysInMonth),
    daysElapsed: Math.round(daysElapsed * 10) / 10, daysInMonth,
    keys: keys.map((k) => ({
      id: k.id, name: k.name, scope: k.scope, scopes: asArr(k.scopes).map(String),
      resource: cleanObj(k.resource), teamId: k.teamId,
      maskedKey: `${k.keyPrefix}...`,
      lastUsedAt: k.lastUsedAt?.toISOString() || null,
    })),
  };
}

const KEY_SCOPES = [
  "read", "write", "flags:read", "flags:write", "groups:read", "groups:write",
  "imports:write", "notifications:write", "ai:write", "captcha:write",
] as const;

// Organisation API keys: bound to a team, with named scopes and a
// resource limit (website ids). The plain key is shown once; only its
// hash is stored, same as personal keys.
async function createOrgApiKey(website: Website, user: User, body: Body) {
  if (user.authVia !== "session") {
    throw forbidden("API keys cannot create other API keys. Sign in with your account.");
  }
  const teamId = str(body.teamId, 60) || website.teamId || "";
  if (!teamId) throw badRequest("This website is not in a team. Transfer it to a team first, or pass a team id.");
  if (user.role !== "admin" && teamRank(await teamRoleOf(user.id, teamId)) < 3) {
    throw forbidden("Only team owners and managers can create organisation keys");
  }
  const scopes = asArr(body.scopes).map((s) => str(s, 40))
    .filter((s) => (KEY_SCOPES as readonly string[]).includes(s));
  const resourceIn = asObj(body.resource);
  const websiteIds = asArr(resourceIn.websiteIds).map((s) => str(s, 60)).filter(Boolean).slice(0, 100);
  const resource = {
    websiteIds: websiteIds.length ? websiteIds
      : website.teamId === teamId ? [website.id] : [],
  };
  const count = await prisma.apiKey.count({ where: { teamId } });
  if (count >= 50) throw badRequest("This team already has 50 keys. Revoke one first.");
  const plain = `pulse_${randomBytes(24).toString("hex")}`;
  const key = await prisma.apiKey.create({
    data: {
      userId: user.id, teamId, name: str(body.name, 80) || "Organisation key",
      scope: scopes.includes("write") || scopes.some((s) => s.endsWith(":write")) ? "write" : "read",
      scopes: (scopes.length ? scopes : ["read"]) as object,
      resource: resource as object,
      keyHash: sha256(plain), keyPrefix: plain.slice(0, 14),
    },
  });
  await audit(user, "gap-api-key.create", website.id, { teamId, scopes: key.scopes });
  return {
    id: key.id, name: key.name, teamId, scopes: asArr(key.scopes),
    resource, maskedKey: `${key.keyPrefix}...`, key: plain,
  };
}

// When the caller used an organisation key, enforce its team, resource
// and scope limits on top of the normal website access check. Personal
// keys and sessions pass through unchanged.
async function assertGapKeyAccess(user: User, website: Website, resource: string, write: boolean) {
  if (user.authVia !== "api-key" || !user.apiKeyId) return;
  const key = await prisma.apiKey.findUnique({ where: { id: user.apiKeyId } });
  if (!key || !key.teamId) return;
  if (website.teamId !== key.teamId) throw forbidden("This key belongs to another organisation");
  const allowedSites = asArr(asObj(key.resource).websiteIds).map(String);
  if (allowedSites.length && !allowedSites.includes(website.id)) {
    throw forbidden("This key is not scoped to this website");
  }
  const scopes = asArr(key.scopes).map(String);
  if (!scopes.length) return;
  const needed = `${resource}:${write ? "write" : "read"}`;
  if (scopes.includes(needed) || scopes.includes(write ? "write" : "read")) return;
  if (!write && scopes.includes(`${resource}:write`)) return;
  throw forbidden(`This key does not carry the ${needed} scope`);
}

async function transferWebsite(website: Website, user: User, body: Body) {
  if (user.authVia !== "session") throw forbidden("Sign in with your account to transfer a website");
  const isOwner = user.role === "admin" || website.userId === user.id
    || (website.teamId ? teamRank(await teamRoleOf(user.id, website.teamId)) >= 4 : false);
  if (!isOwner) throw forbidden("Only the website owner or a team owner can transfer it");
  const toTeamId = str(body.teamId, 60);
  const toPersonal = body.toPersonal === true;
  if (!toTeamId && !toPersonal) throw badRequest("Pass the destination team id, or toPersonal");
  let data: { teamId: string | null; userId: string | null };
  if (toPersonal) {
    data = { teamId: null, userId: user.id };
  } else {
    const team = await prisma.team.findFirst({ where: { id: toTeamId, deletedAt: null } });
    if (!team) throw notFound("Destination team not found");
    if (user.role !== "admin" && !(await canCreateInTeam(user, toTeamId))) {
      throw forbidden("You need member rank or above in the destination team");
    }
    data = { teamId: toTeamId, userId: website.userId };
  }
  const updated = await prisma.website.update({ where: { id: website.id }, data });
  await audit(user, "gap-website.transfer", website.id, {
    fromTeamId: website.teamId, toTeamId: updated.teamId, toPersonal,
  });
  return { id: updated.id, name: updated.name, teamId: updated.teamId, userId: updated.userId };
}

// -------------------------------------------------------- dispatchers

const SENSITIVE = new Set([
  "notifications", "captcha", "imports", "api-keys", "transfer", "segments", "usage",
  "org", "settings", "tracker", "replay", "sql",
]);
const READ_ONLY_POSTS = new Set([
  "flags/evaluate", "groups/funnel", "groups/retention", "sql", "sql/generate",
]);

export async function handleGapRoute(args: {
  method: string; path: string[]; website: Website; user: User;
  body: Body; query: URLSearchParams;
}): Promise<unknown> {
  const { method, website, user, body, query } = args;
  const websiteId = website.id;
  const path = args.path.filter(Boolean);
  const route = path.join("/");
  const resource = path[0] || "overview";
  const write = method !== "GET" && !READ_ONLY_POSTS.has(route);
  // Operator resources are session-only for API keys, write keys included:
  // organisation keys, transfer, notification and CAPTCHA secrets, import
  // credentials, tracker and account settings, replay data. Data surfaces
  // (flags, groups, counters, segments, sql, ai) stay key-accessible.
  const KEY_CLOSED_RESOURCES = new Set([
    "notifications", "captcha", "imports", "api-keys", "transfer", "org",
    "settings", "tracker", "replay",
  ]);
  if (user.authVia === "api-key" && KEY_CLOSED_RESOURCES.has(resource)) {
    throw forbidden("API keys cannot be used here. Sign in with your account instead.");
  }
  await assertGapKeyAccess(user, website, resource, write);
  if (write || (method === "GET" && SENSITIVE.has(resource))) {
    if (!(await canUpdateEntity(user, website))) {
      throw forbidden("You need update access to this website for that");
    }
  }
  const days = clamp(Math.round(num(query.get("days"), 30)), 1, 365);

  if (route === "" || route === "overview") {
    const [flags, groups, rules, jobs, captcha, bots, regressed, ai] = await Promise.all([
      prisma.pulseFeatureFlag.count({ where: { websiteId } }),
      prisma.pulseGroup.count({ where: { websiteId } }),
      prisma.pulseNotificationRule.count({ where: { websiteId } }),
      prisma.pulseImportJob.count({ where: { websiteId } }),
      prisma.pulseCaptchaProject.count({ where: { websiteId } }),
      prisma.pulseBotEvent.count({
        where: { websiteId, createdAt: { gte: new Date(Date.now() - 7 * 86400000) } },
      }),
      prisma.errorIssue.count({ where: { websiteId, regressedAt: { not: null } } }),
      prisma.pulseAiGeneration.count({
        where: { websiteId, createdAt: { gte: new Date(Date.now() - 30 * 86400000) } },
      }),
    ]);
    return { flags, groups, notificationRules: rules, importJobs: jobs, captchaProjects: captcha, botEventsLast7Days: bots, regressedIssues: regressed, aiGenerationsLast30Days: ai };
  }

  // ---- flags
  if (resource === "flags") {
    if (route === "flags" && method === "GET") {
      const rows = await prisma.pulseFeatureFlag.findMany({
        where: { websiteId }, orderBy: { createdAt: "desc" }, take: 200,
      });
      const out = [];
      for (const row of rows) out.push({ ...presentFlag(row), stats: await flagStats(row) });
      return out;
    }
    if (route === "flags" && method === "POST") {
      const key = str(body.key, 60);
      if (!/^[a-z0-9][a-z0-9-_]{1,60}$/.test(key)) {
        throw badRequest("Flag keys use lower case letters, numbers and dashes");
      }
      const existing = await prisma.pulseFeatureFlag.findFirst({ where: { websiteId, key } });
      if (existing) throw badRequest("A flag with that key already exists on this website");
      const row = await prisma.pulseFeatureFlag.create({
        data: {
          websiteId, key, name: str(body.name, 120) || key,
          description: str(body.description, 500) || null,
          enabled: body.enabled !== undefined ? Boolean(body.enabled) : true,
          rolloutPercent: clamp(num(body.rolloutPercent), 0, 100),
          variants: parseFlagVariants(body.variants) as object,
          targeting: parseTargeting(body.targeting) as object,
          remoteConfig: cleanObj(body.remoteConfig) as object,
          conversionEvent: str(body.conversionEvent, 200) || null,
        },
      });
      await audit(user, "gap-flag.create", websiteId, { key });
      return { ...presentFlag(row), stats: await flagStats(row) };
    }
    if (route === "flags/evaluate" && method === "POST") {
      const subjectId = str(body.subjectId, 200);
      if (!subjectId) throw badRequest("Add a subject id to evaluate for");
      const keys = asArr(body.keys).map((k) => str(k, 60)).filter(Boolean);
      return {
        subjectId,
        flags: await evaluateFlagsForSubject(
          websiteId, subjectId, cleanObj(body.context),
          keys.length ? keys : undefined, body.recordExposure !== false,
        ),
      };
    }
    if (path.length === 2 && method === "PATCH") {
      const flag = await prisma.pulseFeatureFlag.findFirst({
        where: { websiteId, OR: [...(isUuid(path[1]) ? [{ id: path[1] }] : []), { key: path[1] }] },
      });
      if (!flag) throw notFound("Flag not found");
      const row = await prisma.pulseFeatureFlag.update({
        where: { id: flag.id },
        data: {
          ...(body.name !== undefined ? { name: str(body.name, 120) || flag.name } : {}),
          ...(body.description !== undefined ? { description: str(body.description, 500) || null } : {}),
          ...(body.enabled !== undefined ? { enabled: Boolean(body.enabled) } : {}),
          ...(body.rolloutPercent !== undefined
            ? { rolloutPercent: clamp(num(body.rolloutPercent), 0, 100) } : {}),
          ...(body.variants !== undefined ? { variants: parseFlagVariants(body.variants) as object } : {}),
          ...(body.targeting !== undefined ? { targeting: parseTargeting(body.targeting) as object } : {}),
          ...(body.remoteConfig !== undefined ? { remoteConfig: cleanObj(body.remoteConfig) as object } : {}),
          ...(body.conversionEvent !== undefined
            ? { conversionEvent: str(body.conversionEvent, 200) || null } : {}),
        },
      });
      await audit(user, "gap-flag.update", websiteId, { key: row.key });
      return { ...presentFlag(row), stats: await flagStats(row) };
    }
    if (path.length === 2 && method === "DELETE") {
      const flag = await prisma.pulseFeatureFlag.findFirst({
        where: { websiteId, OR: [...(isUuid(path[1]) ? [{ id: path[1] }] : []), { key: path[1] }] },
      });
      if (!flag) throw notFound("Flag not found");
      await prisma.pulseFeatureFlag.delete({ where: { id: flag.id } });
      await audit(user, "gap-flag.delete", websiteId, { key: flag.key });
      return { ok: true };
    }
  }

  // ---- groups, counters, heavy users
  if (resource === "groups") {
    if (route === "groups" && method === "GET") {
      const rows = await prisma.pulseGroup.findMany({
        where: { websiteId }, orderBy: { createdAt: "desc" }, take: 200,
        include: { _count: { select: { members: true } } },
      });
      return rows.map((g) => presentGroup(g, g._count.members));
    }
    if (route === "groups" && method === "POST") {
      const groupType = str(body.groupType, 60) || "company";
      const groupKey = str(body.groupKey, 200);
      if (!groupKey) throw badRequest("Add a group key");
      const group = await prisma.pulseGroup.upsert({
        where: { websiteId_groupType_groupKey: { websiteId, groupType, groupKey } },
        create: {
          websiteId, groupType, groupKey, name: str(body.name, 200) || null,
          properties: cleanObj(body.properties) as object,
        },
        update: {
          ...(body.name !== undefined ? { name: str(body.name, 200) || null } : {}),
          ...(body.properties !== undefined ? { properties: cleanObj(body.properties) as object } : {}),
        },
      });
      return presentGroup(group);
    }
    if (route === "groups/assign" && method === "POST") {
      return assignGroupMember(websiteId, body);
    }
    if (route === "groups/heavy-users" && method === "GET") {
      const limit = clamp(Math.round(num(query.get("limit"), 20)), 1, 100);
      const sessions = await prisma.session.findMany({
        where: { websiteId, distinctId: { not: null } },
        select: { id: true, distinctId: true }, take: 10000,
      });
      const bySession = new Map(sessions.map((s) => [s.id, s.distinctId || ""]));
      const events = await prisma.websiteEvent.findMany({
        where: {
          websiteId, sessionId: { in: sessions.map((s) => s.id) },
          createdAt: { gte: new Date(Date.now() - days * 86400000) },
        },
        select: { sessionId: true, createdAt: true }, take: 50000,
      });
      const counts = new Map<string, { distinctId: string; events: number; lastSeenAt: string }>();
      for (const e of events) {
        const distinctId = bySession.get(e.sessionId) || "";
        const row = counts.get(distinctId) || { distinctId, events: 0, lastSeenAt: "" };
        row.events += 1;
        if (e.createdAt.toISOString() > row.lastSeenAt) row.lastSeenAt = e.createdAt.toISOString();
        counts.set(distinctId, row);
      }
      const counters = await prisma.pulseProfileCounter.findMany({
        where: { websiteId }, orderBy: { value: "desc" }, take: 100,
      });
      return {
        days,
        heavyUsers: [...counts.values()].sort((a, b) => b.events - a.events).slice(0, limit),
        topCounters: counters.map((c) => ({ distinctId: c.distinctId, key: c.key, value: c.value })),
      };
    }
    if ((route === "groups/funnel" || route === "groups/retention") && method === "POST") {
      const group = await prisma.pulseGroup.findFirst({
        where: {
          websiteId,
          OR: [
            ...(isUuid(str(body.groupId, 60)) ? [{ id: str(body.groupId, 60) }] : []),
            { groupKey: str(body.groupKey, 200) },
          ],
        },
      });
      if (!group) throw notFound("Group not found");
      const steps = asArr(body.steps).map((s) => str(s, 200)).filter(Boolean).slice(0, 10);
      const summary = await groupSummaries(
        websiteId, group.id, steps, clamp(Math.round(num(body.days, 30)), 1, 365),
      );
      return { group: presentGroup(group), ...summary };
    }
    if (path.length === 3 && path[2] === "members" && method === "GET") {
      const group = isUuid(path[1]) ? await prisma.pulseGroup.findFirst({ where: { websiteId, id: path[1] } }) : null;
      if (!group) throw notFound("Group not found");
      const members = await prisma.pulseGroupMember.findMany({
        where: { websiteId, groupId: group.id }, orderBy: { joinedAt: "desc" }, take: 500,
      });
      return {
        group: presentGroup(group, members.length),
        members: members.map((m) => ({
          id: m.id, distinctId: m.distinctId, properties: cleanObj(m.properties),
          joinedAt: m.joinedAt.toISOString(),
        })),
        summary: await groupSummaries(websiteId, group.id, [], days),
      };
    }
    if (path.length === 2 && method === "DELETE") {
      const group = isUuid(path[1]) ? await prisma.pulseGroup.findFirst({ where: { websiteId, id: path[1] } }) : null;
      if (!group) throw notFound("Group not found");
      await prisma.pulseGroup.delete({ where: { id: group.id } });
      return { ok: true };
    }
  }
  if (resource === "counters") {
    if (method === "GET") {
      const distinctId = str(query.get("distinctId") || "", 200);
      const rows = await prisma.pulseProfileCounter.findMany({
        where: { websiteId, ...(distinctId ? { distinctId } : {}) },
        orderBy: [{ key: "asc" }, { value: "desc" }], take: 500,
      });
      return rows.map((r) => ({ distinctId: r.distinctId, key: r.key, value: r.value }));
    }
    if (method === "POST") return adjustCounter(websiteId, body);
  }

  // ---- imports
  if (resource === "imports") {
    if (route === "imports" && method === "GET") {
      const jobs = await prisma.pulseImportJob.findMany({
        where: { websiteId }, orderBy: { createdAt: "desc" }, take: 50,
      });
      return { sources: [...IMPORT_SOURCES], jobs: jobs.map(presentImportJob) };
    }
    if (route === "imports" && method === "POST") return runImport(websiteId, body, user);
    if (path.length === 3 && path[2] === "retry" && method === "POST") {
      return retryImport(websiteId, path[1], user);
    }
  }

  // ---- notifications
  if (resource === "notifications") {
    if (route === "notifications" && method === "GET") {
      const [rules, logs] = await Promise.all([
        prisma.pulseNotificationRule.findMany({
          where: { websiteId }, orderBy: { createdAt: "desc" }, take: 100,
        }),
        prisma.pulseNotificationLog.findMany({
          where: { websiteId }, orderBy: { createdAt: "desc" }, take: 100,
        }),
      ]);
      return {
        rules: rules.map(presentRule),
        history: logs.map((l) => ({
          id: l.id, ruleId: l.ruleId, status: l.status, delivered: l.delivered,
          message: l.message, createdAt: l.createdAt.toISOString(),
        })),
        templateVariables: [...TEMPLATE_VARIABLES],
      };
    }
    if (route === "notifications" && method === "POST") {
      const row = await prisma.pulseNotificationRule.create({
        data: { websiteId, ...ruleInput(body) },
      });
      await audit(user, "gap-notification.create", websiteId, { ruleId: row.id, channel: row.channel });
      return presentRule(row);
    }
    if (route === "notifications/evaluate" && method === "POST") {
      const eventName = str(body.eventName, 200);
      if (!eventName) throw badRequest("Add the event name to check rules against");
      return {
        fired: await evaluateNotificationRules(websiteId, {
          eventName, path: str(body.path, 500) || null,
          distinctId: str(body.distinctId, 200) || null,
          sessionId: str(body.sessionId, 60) || null,
        }),
      };
    }
    if (route === "notifications/push-public-key" && method === "GET") {
      // The browser needs this as applicationServerKey when it
      // subscribes. Null means web push is not configured here.
      const publicKey = vapidPublicKey();
      return { publicKey, configured: Boolean(publicKey) };
    }
    if (path.length >= 2 && path[1] !== "rules" && path[1] !== "history"
      && path[1] !== "push-public-key") {
      const rule = isUuid(path[1]) ? await prisma.pulseNotificationRule.findFirst({
        where: { websiteId, id: path[1] },
      }) : null;
      if (!rule) throw notFound("Notification rule not found");
      if (path.length === 2 && method === "PATCH") {
        const row = await prisma.pulseNotificationRule.update({
          where: { id: rule.id }, data: ruleInput(body, rule),
        });
        return presentRule(row);
      }
      if (path.length === 2 && method === "DELETE") {
        await prisma.pulseNotificationRule.delete({ where: { id: rule.id } });
        return { ok: true };
      }
      if (path[2] === "test" && method === "POST") {
        return fireRule(rule, website.name, {
          eventName: rule.eventName || asArr(rule.funnelSteps).map(String).at(-1) || "test",
          path: "/test", distinctId: "test",
        });
      }
      if (path[2] === "push-subscriptions" && method === "POST") {
        // Endpoint shape and length, https, and both keys are checked
        // here; only the clean subscription shape is stored.
        const subscription = validatePushSubscription(body.subscription);
        const config = asObj(rule.config);
        const existing = asArr(config.subscriptions).filter(isObj)
          .filter((s) => str(s.endpoint, 2000) !== subscription.endpoint);
        existing.push(subscription as unknown as Body);
        const row = await prisma.pulseNotificationRule.update({
          where: { id: rule.id },
          data: { config: { ...config, subscriptions: existing.slice(-100) } as object },
        });
        return presentRule(row);
      }
      if (path[2] === "push-subscriptions" && method === "DELETE") {
        const endpoint = str(body.endpoint, 2000);
        const config = asObj(rule.config);
        const kept = asArr(config.subscriptions).filter(isObj)
          .filter((s) => str(s.endpoint, 2000) !== endpoint);
        const row = await prisma.pulseNotificationRule.update({
          where: { id: rule.id },
          data: { config: { ...config, subscriptions: kept } as object },
        });
        return presentRule(row);
      }
    }
  }

  // ---- AI
  if (resource === "ai") {
    if (method === "GET") return aiStats(websiteId, days);
    if (route === "ai/ingest" && method === "POST") return recordAiGeneration(websiteId, body);
  }

  // ---- CAPTCHA
  if (resource === "captcha") {
    if (route === "captcha" && method === "GET") {
      const projects = await prisma.pulseCaptchaProject.findMany({
        where: { websiteId }, orderBy: { createdAt: "desc" }, take: 100,
      });
      return { projects: projects.map(presentCaptchaProject), analytics: await captchaAnalytics(websiteId, days) };
    }
    if (route === "captcha" && method === "POST") {
      const siteKey = `pulse_captcha_${randomBytes(12).toString("hex")}`;
      const secret = `pulse_captcha_secret_${randomBytes(24).toString("hex")}`;
      const row = await prisma.pulseCaptchaProject.create({
        data: {
          websiteId, name: str(body.name, 120) || "CAPTCHA",
          siteKey, secretHash: sha256(secret),
          difficulty: clamp(Math.round(num(body.difficulty, 18)), 8, 28),
          allowedOrigins: asArr(body.allowedOrigins).map((o) => str(o, 200)).filter(Boolean).slice(0, 20) as object,
        },
      });
      await audit(user, "gap-captcha.create", websiteId, { projectId: row.id });
      // Secret shown once, here. Only its hash is stored.
      return { ...presentCaptchaProject(row), secret };
    }
    if (path.length === 2 && (method === "PATCH" || method === "DELETE")) {
      const project = isUuid(path[1]) ? await prisma.pulseCaptchaProject.findFirst({
        where: { websiteId, id: path[1] },
      }) : null;
      if (!project) throw notFound("CAPTCHA project not found");
      if (method === "DELETE") {
        await prisma.pulseCaptchaProject.delete({ where: { id: project.id } });
        return { ok: true };
      }
      const row = await prisma.pulseCaptchaProject.update({
        where: { id: project.id },
        data: {
          ...(body.name !== undefined ? { name: str(body.name, 120) || project.name } : {}),
          ...(body.enabled !== undefined ? { enabled: Boolean(body.enabled) } : {}),
          ...(body.difficulty !== undefined
            ? { difficulty: clamp(Math.round(num(body.difficulty, 18)), 8, 28) } : {}),
          ...(body.allowedOrigins !== undefined
            ? { allowedOrigins: asArr(body.allowedOrigins).map((o) => str(o, 200)).filter(Boolean).slice(0, 20) as object } : {}),
        },
      });
      return presentCaptchaProject(row);
    }
  }

  // ---- bots summary (rows are written by the bot-detection stream)
  // Exact route only: bots/config and bots/exclusions are handled with
  // the other site settings below and must not be shadowed by this.
  if (route === "bots" && method === "GET") {
    const since = new Date(Date.now() - days * 86400000);
    const rows = await prisma.pulseBotEvent.findMany({
      where: { websiteId, createdAt: { gte: since } },
      orderBy: { createdAt: "desc" }, take: 5000,
    });
    const byCategory = new Map<string, number>();
    for (const r of rows) byCategory.set(r.category, (byCategory.get(r.category) || 0) + 1);
    return {
      days, total: rows.length,
      byCategory: [...byCategory.entries()].map(([category, count]) => ({ category, count })),
      recent: rows.slice(0, 100).map((r) => ({
        id: r.id, category: r.category, reason: r.reason, userAgent: r.userAgent,
        urlPath: r.urlPath, hostname: r.hostname, country: r.country, asn: r.asn,
        score: r.score, createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  // ---- organisation segments
  if (resource === "segments") {
    if (method === "GET") {
      const teamId = website.teamId;
      const rows = await prisma.segment.findMany({
        where: {
          OR: [
            { websiteId },
            ...(teamId ? [{ scope: "team", teamId }] : []),
          ],
        },
        orderBy: { createdAt: "desc" }, take: 200,
      });
      return rows.map((s) => ({
        id: s.id, websiteId: s.websiteId, scope: s.scope, teamId: s.teamId,
        type: s.type, name: s.name, parameters: cleanObj(s.parameters),
      }));
    }
    if (method === "POST") {
      const scope = str(body.scope, 20) || "website";
      if (!["website", "team"].includes(scope)) throw badRequest("Scope is website or team");
      const teamId = scope === "team" ? (str(body.teamId, 60) || website.teamId) : null;
      if (scope === "team" && !teamId) {
        throw badRequest("This website is not in a team, so it cannot hold a team segment");
      }
      if (teamId && user.role !== "admin" && !(await canCreateInTeam(user, teamId))) {
        throw forbidden("You need member rank or above in that team");
      }
      const name = str(body.name, 120);
      if (!name) throw badRequest("Name the segment");
      const row = await prisma.segment.create({
        data: {
          websiteId, scope, teamId, type: str(body.type, 40) || "segment",
          name, parameters: cleanObj(body.parameters) as object,
        },
      });
      return { id: row.id, scope: row.scope, teamId: row.teamId, name: row.name, parameters: cleanObj(row.parameters) };
    }
    if (path.length === 2 && method === "DELETE") {
      const row = isUuid(path[1]) ? await prisma.segment.findFirst({ where: { id: path[1], websiteId } }) : null;
      if (!row) throw notFound("Segment not found");
      await prisma.segment.delete({ where: { id: row.id } });
      return { ok: true };
    }
  }

  if (resource === "api-keys" && method === "POST") return createOrgApiKey(website, user, body);
  if (resource === "usage" && method === "GET") return apiUsage(websiteId);
  if (resource === "transfer" && method === "POST") return transferWebsite(website, user, body);

  if (resource === "preferences") {
    if (method === "GET") {
      const row = await prisma.user.findUnique({
        where: { id: user.id }, select: { timezone: true, hourFormat: true },
      });
      return row || { timezone: "UTC", hourFormat: 24 };
    }
    if (method === "PATCH" || method === "POST") {
      if (user.authVia !== "session") throw forbidden("Sign in with your account to change preferences");
      const timezone = str(body.timezone, 60) || "UTC";
      try { new Intl.DateTimeFormat("en", { timeZone: timezone }); }
      catch { throw badRequest("That timezone name is not recognised"); }
      const hourFormat = body.hourFormat === "language" || body.hourFormat === 0 ? 0 : body.hourFormat === "12h" || num(body.hourFormat, 24) === 12 ? 12 : 24;
      const row = await prisma.user.update({
        where: { id: user.id }, data: { timezone, hourFormat },
        select: { timezone: true, hourFormat: true },
      });
      return row;
    }
  }

  // ---- UI-facing aliases and report endpoints
  const settingRow = () => prisma.pulseSiteSetting.upsert({
    where: { websiteId }, create: { websiteId }, update: {},
  });
  if (route === "bots/config" || route === "tracker" || route === "replay/config") {
    const field = route === "bots/config" ? "botConfig" : "trackerConfig";
    if (method === "GET") {
      const row = await settingRow();
      return cleanObj(row[field]);
    }
    if (method === "POST" || method === "PATCH") {
      const row = await settingRow();
      const merged = { ...cleanObj(row[field]), ...cleanObj(body) };
      await prisma.pulseSiteSetting.update({
        where: { websiteId }, data: { [field]: merged as object },
      });
      await audit(user, `gap-${route}.update`, websiteId, {});
      return merged;
    }
  }
  if (route === "bots/exclusions" && method === "POST") {
    const kind = str(body.kind, 40);
    const value = str(body.value, 300);
    const map: Record<string, string> = {
      cidr: "excludeIps", asn: "excludeAsns", userAgent: "excludeUserAgents",
      queryParam: "excludeQueryParams", hostname: "excludeHostnames",
      allowedOrigin: "allowedOrigins", trustedIp: "trustedIps",
      path: "excludePaths", country: "excludeCountries",
    };
    if (!map[kind] || !value) throw badRequest("Pick a list and add a value");
    const row = await settingRow();
    const config = cleanObj(row.botConfig);
    const list = asArr(config[map[kind]]).map(String);
    if (!list.includes(value)) list.push(value);
    config[map[kind]] = list.slice(0, 100);
    await prisma.pulseSiteSetting.update({
      where: { websiteId }, data: { botConfig: config as object },
    });
    return config;
  }
  if (route === "notifications/rules") {
    if (method === "GET") {
      const rules = await prisma.pulseNotificationRule.findMany({
        where: { websiteId }, orderBy: { createdAt: "desc" }, take: 100,
      });
      return rules.map(presentRule);
    }
    if (method === "POST") {
      const row = await prisma.pulseNotificationRule.create({
        data: { websiteId, ...ruleInput(body) },
      });
      await audit(user, "gap-notification.create", websiteId, { ruleId: row.id });
      return presentRule(row);
    }
  }
  if (route === "notifications/history" && method === "GET") {
    const logs = await prisma.pulseNotificationLog.findMany({
      where: { websiteId }, orderBy: { createdAt: "desc" }, take: 100,
    });
    return logs.map((l) => ({
      id: l.id, ruleId: l.ruleId, status: l.status, delivered: l.delivered,
      message: l.message, createdAt: l.createdAt.toISOString(),
    }));
  }
  if (route === "channels" && method === "GET") {
    const since = new Date(Date.now() - days * 86400000);
    const grouped = await prisma.session.groupBy({
      by: ["channel"],
      where: { websiteId, createdAt: { gte: since } },
      _count: { _all: true },
    });
    return grouped.map((g) => ({
      channel: g.channel || "Direct", name: g.channel || "Direct",
      sessions: g._count._all, count: g._count._all,
    })).sort((a, b) => b.count - a.count);
  }
  if (route === "network" && method === "GET") {
    const since = new Date(Date.now() - days * 86400000);
    const out: Record<string, unknown>[] = [];
    for (const field of ["isp", "organization", "usageType", "connectionType"] as const) {
      const grouped = await prisma.session.groupBy({
        by: [field],
        where: { websiteId, createdAt: { gte: since }, [field]: { not: null } },
        _count: { _all: true },
      });
      for (const g of grouped) {
        out.push({
          kind: field, name: String(g[field]), value: String(g[field]),
          sessions: g._count._all, count: g._count._all,
        });
      }
    }
    return out.sort((a, b) => Number(b.count) - Number(a.count));
  }
  if (route === "captcha/stats" && method === "GET") {
    return captchaAnalytics(websiteId, days);
  }
  if (route === "captcha/config" && method === "POST") {
    const existing = await prisma.pulseCaptchaProject.findFirst({
      where: { websiteId }, orderBy: { createdAt: "desc" },
    });
    if (!existing) {
      const siteKey = `pulse_captcha_${randomBytes(12).toString("hex")}`;
      const secret = `pulse_captcha_secret_${randomBytes(24).toString("hex")}`;
      const row = await prisma.pulseCaptchaProject.create({
        data: {
          websiteId, name: str(body.name, 120) || "CAPTCHA", siteKey,
          secretHash: sha256(secret),
          difficulty: clamp(Math.round(num(body.difficulty, 18)), 8, 28),
          allowedOrigins: asArr(body.allowedOrigins).map((o) => str(o, 200)).filter(Boolean).slice(0, 20) as object,
        },
      });
      return { ...presentCaptchaProject(row), secret };
    }
    const row = await prisma.pulseCaptchaProject.update({
      where: { id: existing.id },
      data: {
        ...(body.enabled !== undefined ? { enabled: Boolean(body.enabled) } : {}),
        ...(body.difficulty !== undefined
          ? { difficulty: clamp(Math.round(num(body.difficulty, 18)), 8, 28) } : {}),
        ...(body.allowedOrigins !== undefined
          ? { allowedOrigins: asArr(body.allowedOrigins).map((o) => str(o, 200)).filter(Boolean).slice(0, 20) as object } : {}),
      },
    });
    return presentCaptchaProject(row);
  }
  if (route === "ai/generations" && method === "GET") return aiStats(websiteId, days);
  if (route === "ai/config" && method === "POST") {
    // Provider keys are never stored here; only non-secret choices.
    const row = await settingRow();
    const config = { ...cleanObj(row.trackerConfig), aiProvider: str(body.provider, 60), aiModel: str(body.model, 120) };
    await prisma.pulseSiteSetting.update({
      where: { websiteId }, data: { trackerConfig: config as object },
    });
    return { ok: true, provider: config.aiProvider, model: config.aiModel };
  }
  if (route === "org/api-keys") {
    if (method === "GET") {
      const keys = await prisma.apiKey.findMany({
        where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 100,
        select: {
          id: true, name: true, teamId: true, scopes: true, resource: true,
          createdAt: true, lastUsedAt: true,
        },
      });
      return keys.map((k) => ({
        ...k, createdAt: k.createdAt.toISOString(),
        lastUsedAt: k.lastUsedAt?.toISOString() || null,
      }));
    }
    if (method === "POST") return createOrgApiKey(website, user, body);
  }
  if (route === "org/api-usage" && method === "GET") return apiUsage(websiteId);
  if (route === "org/segments") {
    const teamId = website.teamId;
    if (method === "GET") {
      const rows = await prisma.segment.findMany({
        where: { OR: [{ websiteId }, ...(teamId ? [{ scope: "team", teamId }] : [])] },
        orderBy: { createdAt: "desc" }, take: 200,
      });
      return rows.map((s) => ({
        id: s.id, scope: s.scope, teamId: s.teamId, type: s.type,
        name: s.name, parameters: cleanObj(s.parameters),
      }));
    }
    if (method === "POST") {
      const scopeRaw = str(body.scope, 30);
      const scope = scopeRaw === "organisation" || scopeRaw === "team" ? "team" : "website";
      if (scope === "team" && !teamId) {
        throw badRequest("This website is not in a team, so it cannot hold a team segment");
      }
      const name = str(body.name, 120);
      if (!name) throw badRequest("Name the segment");
      const parameters = typeof body.filters === "string"
        ? { filters: body.filters.slice(0, 2000) }
        : cleanObj(body.parameters ?? body.filters);
      const row = await prisma.segment.create({
        data: {
          websiteId, scope, teamId: scope === "team" ? teamId : null,
          type: str(body.type, 40) || "segment", name,
          parameters: parameters as object,
        },
      });
      return { id: row.id, scope: row.scope, name: row.name, parameters };
    }
  }
  if (route === "replay/rage-clicks" && method === "GET") {
    const since = new Date(Date.now() - days * 86400000);
    const rows = await prisma.websiteEvent.findMany({
      where: {
        websiteId, createdAt: { gte: since },
        eventName: { contains: "rage", mode: "insensitive" },
      },
      orderBy: { createdAt: "desc" }, take: 200,
      select: { id: true, urlPath: true, eventName: true, createdAt: true },
    });
    return rows.map((r) => ({
      id: r.id, path: r.urlPath, name: r.eventName,
      createdAt: r.createdAt.toISOString(),
    }));
  }
  if (route === "performance/phases" && method === "GET") {
    const since = new Date(Date.now() - days * 86400000);
    const agg = await prisma.websiteEvent.aggregate({
      where: { websiteId, createdAt: { gte: since } },
      _avg: {
        dnsMs: true, tlsMs: true, connectMs: true, responseMs: true,
        renderMs: true, domLoadMs: true, fullLoadMs: true,
      },
      _count: { _all: true },
    });
    return Object.entries(agg._avg).map(([phase, value]) => ({
      phase, name: phase, avgMs: value === null ? null : Math.round(value),
      samples: agg._count._all,
    }));
  }
  if (route === "groups/counters" && method === "POST") {
    return adjustCounter(websiteId, body);
  }
  if (route === "imports/bulk" && method === "POST") {
    return runImport(websiteId, { ...body, source: "bulk" }, user);
  }
  if (route === "settings") {
    if (method === "GET") {
      const row = await prisma.user.findUnique({
        where: { id: user.id }, select: { timezone: true, hourFormat: true },
      });
      const setting = await settingRow();
      return {
        timezone: row?.timezone || "UTC", hourFormat: row?.hourFormat || 24,
        tabLiveCount: Boolean(cleanObj(setting.trackerConfig).tabLiveCount),
      };
    }
    if (method === "POST" || method === "PATCH") {
      if (user.authVia !== "session") throw forbidden("Sign in with your account to change settings");
      const timezone = str(body.timezone, 60) || "UTC";
      try { new Intl.DateTimeFormat("en", { timeZone: timezone }); }
      catch { throw badRequest("That timezone name is not recognised"); }
      const hourFormat = body.hourFormat === "language" || body.hourFormat === 0 ? 0 : body.hourFormat === "12h" || num(body.hourFormat, 24) === 12 ? 12 : 24;
      await prisma.user.update({
        where: { id: user.id }, data: { timezone, hourFormat },
      });
      const setting = await settingRow();
      const config = {
        ...cleanObj(setting.trackerConfig),
        tabLiveCount: Boolean(body.tabLiveCount),
      };
      await prisma.pulseSiteSetting.update({
        where: { websiteId }, data: { trackerConfig: config as object },
      });
      return { timezone, hourFormat, tabLiveCount: config.tabLiveCount };
    }
  }
  if (route === "sql/generate" && method === "POST") {
    const ask = str(body.prompt || body.question, 500).toLowerCase();
    const sql = ask.includes("referr")
      ? "SELECT referrer_domain, count(*) AS views FROM pageviews GROUP BY referrer_domain ORDER BY views DESC LIMIT 20"
      : ask.includes("country")
        ? "SELECT country, count(*) AS sessions FROM sessions GROUP BY country ORDER BY sessions DESC LIMIT 20"
        : ask.includes("event")
          ? "SELECT event_name, count(*) AS events FROM events GROUP BY event_name ORDER BY events DESC LIMIT 20"
          : "SELECT path, count(*) AS views FROM pageviews GROUP BY path ORDER BY views DESC LIMIT 20";
    return { sql };
  }
  if (route === "sql" && method === "POST") {
    // The query text is parsed against an allowlist grammar and rebuilt
    // with literals as parameters; it is never executed as written. The
    // only tables are pageviews, events and sessions, pre-scoped to this
    // website, so view-only members and guests cannot reach user, API
    // key, share or any other table.
    let built;
    try {
      built = buildSandboxSql(str(body.sql, 2000));
    } catch (error) {
      if (error instanceof SqlSandboxError) throw badRequest(error.message);
      throw error;
    }
    const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
      built.text, websiteId, ...built.values,
    );
    return rows.map((row) => Object.fromEntries(
      Object.entries(row).map(([k, v]) => [k, typeof v === "bigint" ? Number(v) : v]),
    ));
  }

  throw notFound("That gaps endpoint does not exist");
}

// Public, tracker-facing endpoints. Website existence is checked, bodies
// are size-capped by the route, and AI ingest additionally needs an API
// key whose owner can update the website.
export async function handlePublicGapRoute(args: {
  method: string; path: string[]; body: Body; query: URLSearchParams;
  origin: string | null; apiUser: User | null;
}): Promise<unknown> {
  const { method, body, query, origin, apiUser } = args;
  const path = args.path.filter(Boolean);
  const route = path.join("/");
  const websiteId = str(body.websiteId || query.get("websiteId") || "", 60);
  const requireWebsite = async () => {
    if (!websiteId) throw badRequest("Add the website id");
    const website = await prisma.website.findFirst({ where: { id: websiteId, deletedAt: null } });
    if (!website) throw notFound("Website not found");
    // Browser callers from another site cannot write flag, group or
    // counter state for this website. A missing Origin (server-side
    // callers) is allowed; the rate limit and small public steps are
    // the brake there, the same trust model as tracker ingestion.
    if (method === "POST" && origin && website.domain) {
      let originHost = "";
      try { originHost = new URL(origin).hostname.toLowerCase(); } catch { originHost = ""; }
      const domain = website.domain.toLowerCase()
        .replace(/^https?:\/\//, "").split("/")[0].split(":")[0]
        .replace(/^www\./, "");
      const host = originHost.replace(/^www\./, "");
      if (host && host !== domain && !host.endsWith(`.${domain}`)) {
        throw forbidden("That origin cannot write for this website");
      }
    }
    return website;
  };

  if (route === "flags/evaluate" && method === "POST") {
    const website = await requireWebsite();
    const subjectId = str(body.subjectId, 200);
    if (!subjectId) throw badRequest("Add a subject id");
    const keys = asArr(body.keys).map((k) => str(k, 60)).filter(Boolean);
    return {
      subjectId,
      flags: await evaluateFlagsForSubject(
        website.id, subjectId, cleanObj(body.context), keys.length ? keys : undefined,
      ),
    };
  }
  if (route === "flags/config" && (method === "GET" || method === "POST")) {
    const website = await requireWebsite();
    const subjectId = str(body.subjectId || query.get("subjectId") || "", 200) || "anonymous";
    const results = await evaluateFlagsForSubject(website.id, subjectId, cleanObj(body.context));
    const config: Body = {};
    for (const r of results) config[r.key] = { enabled: r.enabled, variant: r.variant, value: r.value };
    return { subjectId, config };
  }
  if (route === "flags/convert" && method === "POST") {
    const website = await requireWebsite();
    const subjectId = str(body.subjectId, 200);
    const key = str(body.key, 60);
    if (!subjectId || !key) throw badRequest("Add the flag key and subject id");
    const updated = await prisma.pulseFlagExposure.updateMany({
      where: { websiteId: website.id, flagKey: key, subjectId },
      data: { converted: true },
    });
    return { ok: true, updated: updated.count };
  }
  if (route === "groups/identify" && method === "POST") {
    const website = await requireWebsite();
    return assignGroupMember(website.id, body, { publicCaller: true });
  }
  if (route === "counters" && method === "POST") {
    const website = await requireWebsite();
    // Public counters only move by small steps; setting absolute values
    // stays a signed-in action.
    const mode = str(body.mode, 20) || "increment";
    if (mode === "set") throw forbidden("Setting a counter needs a signed-in request");
    return adjustCounter(website.id, {
      ...body, amount: clamp(num(body.amount, 1), -10, 10),
    });
  }
  if (route === "ai/ingest" && method === "POST") {
    const website = await requireWebsite();
    if (!apiUser) throw unauthorized("AI ingest needs an API key");
    if (!(await canUpdateEntity(apiUser, website))) {
      throw forbidden("That API key cannot write to this website");
    }
    await assertGapKeyAccess(apiUser, website, "ai", true);
    return recordAiGeneration(website.id, body);
  }
  if (route === "captcha/challenge" && method === "POST") {
    const project = await captchaProjectBySiteKey(str(body.siteKey, 120), origin);
    const challenge = randomBytes(24).toString("hex");
    const row = await prisma.pulseCaptchaChallenge.create({
      data: {
        websiteId: project.websiteId, projectId: project.id, challenge,
        difficulty: project.difficulty,
        expiresAt: new Date(Date.now() + 5 * 60000),
      },
    });
    return {
      challenge: row.challenge, difficulty: row.difficulty,
      expiresAt: row.expiresAt.toISOString(),
      algorithm: "sha256(challenge + ':' + nonce) with difficulty leading zero bits",
    };
  }
  if (route === "captcha/validate" && method === "POST") {
    const project = await captchaProjectBySiteKey(str(body.siteKey, 120), origin);
    const challenge = str(body.challenge, 120);
    const nonce = str(body.nonce, 120);
    if (!challenge || !nonce) throw badRequest("Add the challenge and nonce");
    const row = await prisma.pulseCaptchaChallenge.findFirst({
      where: { projectId: project.id, challenge },
    });
    if (!row) throw notFound("Challenge not found");
    if (row.solvedAt) throw badRequest("That challenge was already solved");
    if (row.expiresAt < new Date()) throw badRequest("That challenge expired. Ask for a new one.");
    if (row.attempts >= 20) throw badRequest("Too many attempts on that challenge");
    if (!powValid(challenge, nonce, row.difficulty)) {
      await prisma.pulseCaptchaChallenge.update({
        where: { id: row.id }, data: { attempts: { increment: 1 } },
      });
      return { ok: false, error: "Proof of work does not meet the difficulty" };
    }
    await prisma.pulseCaptchaChallenge.update({
      where: { id: row.id },
      data: { solvedAt: new Date(), attempts: { increment: 1 } },
    });
    return { ok: true, token: captchaToken(project.id, row.id) };
  }
  if (route === "captcha/verify" && method === "POST") {
    const secret = str(body.secret, 200);
    const token = str(body.token, 1000);
    if (!secret || !token) throw badRequest("Add the project secret and token");
    const project = await prisma.pulseCaptchaProject.findUnique({
      where: { siteKey: str(body.siteKey, 120) },
    });
    if (!project) throw notFound("CAPTCHA project not found");
    const given = Buffer.from(sha256(secret));
    const stored = Buffer.from(project.secretHash);
    if (given.length !== stored.length || !timingSafeEqual(given, stored)) {
      throw forbidden("That secret does not match this CAPTCHA project");
    }
    const [bodyPart, sig] = token.split(".");
    const expected = createHmac("sha256", secretKey()).update(`captcha:${bodyPart}`).digest("base64url");
    if (!bodyPart || !sig || sig.length !== expected.length
      || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
      return { ok: false, error: "Token signature does not check out" };
    }
    let claims: Body;
    try { claims = JSON.parse(Buffer.from(bodyPart, "base64url").toString()) as Body; }
    catch { return { ok: false, error: "Token could not be read" }; }
    if (claims.p !== project.id || num(claims.exp) < Date.now() / 1000) {
      return { ok: false, error: "Token expired or belongs to another project" };
    }
    const challenge = await prisma.pulseCaptchaChallenge.findFirst({
      where: { id: isUuid(str(claims.c, 60)) ? str(claims.c, 60) : "00000000-0000-4000-a000-000000000000", projectId: project.id },
    });
    if (!challenge?.solvedAt) return { ok: false };
    // Single use: consuming the challenge means the same token cannot
    // verify twice. The delete is the atomic claim, so two concurrent
    // verifies cannot both succeed.
    const consumed = await prisma.pulseCaptchaChallenge.deleteMany({
      where: { id: challenge.id, solvedAt: { not: null } },
    });
    return { ok: consumed.count === 1 };
  }

  throw notFound("That public gaps endpoint does not exist");
}
