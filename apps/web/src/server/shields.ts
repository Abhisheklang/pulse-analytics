import { randomUUID } from "crypto";
import net from "net";
import { getJsonSetting, setJsonSetting } from "./app-settings";
import { badRequest } from "./errors";

// Shields keep your own traffic out of your reports: visits from your
// office address, your staging hostname, a whole country, or pages like
// /admin never get stored. Rules live in app_setting under one key per
// website. The visitor address is only compared in memory at ingestion;
// it is never written to the database or a log. The only addresses stored
// are the ones the site owner typed into a rule themselves.

export type ShieldKind = "ip" | "hostname" | "country" | "page";

export type ShieldRule = {
  id: string;
  kind: ShieldKind;
  value: string;
  note: string | null;
  createdAt: string;
};

export type ShieldContext = {
  ip?: string | null;
  hostname?: string | null;
  country?: string | null;
  path?: string | null;
};

const MAX_RULES = 100;
const keyFor = (websiteId: string) => `shields:${websiteId}`;

function normalizeIp(raw: string) {
  let ip = raw.trim().toLowerCase().replace(/^\[|\]$/g, "");
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) ip = mapped[1];
  return ip;
}

// Turns an address into a number so CIDR ranges can be compared the same
// way for IPv4 and IPv6.
function ipToBigInt(ip: string): bigint | null {
  const clean = normalizeIp(ip);
  if (net.isIPv4(clean)) {
    return clean.split(".").reduce((acc, part) => (acc << 8n) + BigInt(part), 0n);
  }
  if (!net.isIPv6(clean)) return null;
  const [left, right] = clean.split("::");
  const head = left ? left.split(":") : [];
  const tail = right ? right.split(":") : [];
  // A trailing dotted part, as in ::ffff:1.2.3.4, counts as two groups.
  const expand = (groups: string[]) => groups.flatMap((group) => {
    if (!group.includes(".")) return [group];
    const [a, b, c, d] = group.split(".").map(Number);
    return [((a << 8) + b).toString(16), ((c << 8) + d).toString(16)];
  });
  const headGroups = expand(head);
  const tailGroups = expand(tail);
  const missing = 8 - headGroups.length - tailGroups.length;
  if (missing < 0 || (right === undefined && missing !== 0)) return null;
  const groups = [...headGroups, ...Array(missing).fill("0"), ...tailGroups];
  if (groups.length !== 8) return null;
  return groups.reduce((acc, group) => (acc << 16n) + BigInt(parseInt(group || "0", 16)), 0n);
}

export function parseIpRule(value: string): { ip: string; prefix: number; bits: number } | null {
  const [address, prefixText, ...rest] = value.trim().split("/");
  if (rest.length) return null;
  const ip = normalizeIp(address || "");
  const version = net.isIP(ip);
  if (!version) return null;
  const bits = version === 4 ? 32 : 128;
  if (prefixText === undefined) return { ip, prefix: bits, bits };
  if (!/^\d{1,3}$/.test(prefixText)) return null;
  const prefix = Number(prefixText);
  if (prefix < 0 || prefix > bits) return null;
  return { ip, prefix, bits };
}

export function ipMatchesRule(ip: string | null | undefined, ruleValue: string) {
  if (!ip) return false;
  const rule = parseIpRule(ruleValue);
  if (!rule) return false;
  const candidate = normalizeIp(ip);
  if ((net.isIP(candidate) === 4) !== (rule.bits === 32)) return false;
  const ruleNumber = ipToBigInt(rule.ip);
  const candidateNumber = ipToBigInt(candidate);
  if (ruleNumber === null || candidateNumber === null) return false;
  const shift = BigInt(rule.bits - rule.prefix);
  return (ruleNumber >> shift) === (candidateNumber >> shift);
}

const HOSTNAME_PATTERN = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

export function normalizeShieldValue(kind: ShieldKind, raw: unknown): string {
  const value = String(raw || "").trim();
  if (!value) throw badRequest("Add a value for this shield rule");
  if (kind === "ip") {
    const parsed = parseIpRule(value);
    if (!parsed) throw badRequest("That does not look like an IP address or CIDR range");
    return parsed.prefix === parsed.bits ? parsed.ip : `${parsed.ip}/${parsed.prefix}`;
  }
  if (kind === "hostname") {
    const host = value.toLowerCase().replace(/^https?:\/\//, "").split("/")[0].split(":")[0];
    const bare = host.startsWith("*.") ? host.slice(2) : host;
    if (!HOSTNAME_PATTERN.test(bare) && bare !== "localhost") {
      throw badRequest("That does not look like a hostname. Use example.com or *.example.com");
    }
    return host;
  }
  if (kind === "country") {
    const code = value.toUpperCase();
    if (!/^[A-Z]{2}$/.test(code)) throw badRequest("Use the two letter country code, like IN or DE");
    return code;
  }
  // page: a path prefix such as /admin. Query strings and fragments are
  // dropped so a pasted full URL still works.
  let path = value;
  try {
    if (/^https?:\/\//i.test(value)) path = new URL(value).pathname;
  } catch {
    throw badRequest("That page path does not look right");
  }
  path = path.split(/[?#]/)[0];
  if (!path.startsWith("/")) path = `/${path}`;
  if (path.length > 500 || /[\s\\]/.test(path)) throw badRequest("That page path does not look right");
  return path;
}

export function validateShieldInput(body: Record<string, unknown>) {
  const kind = String(body.kind || "") as ShieldKind;
  if (!["ip", "hostname", "country", "page"].includes(kind)) {
    throw badRequest("Choose what to shield: ip, hostname, country or page");
  }
  const value = normalizeShieldValue(kind, body.value);
  const note = body.note ? String(body.note).trim().slice(0, 120) || null : null;
  return { kind, value, note };
}

export function ruleMatches(rule: ShieldRule, ctx: ShieldContext): boolean {
  if (rule.kind === "ip") return ipMatchesRule(ctx.ip, rule.value);
  if (rule.kind === "hostname") {
    const host = (ctx.hostname || "").toLowerCase().split(":")[0];
    if (!host) return false;
    if (rule.value.startsWith("*.")) {
      const suffix = rule.value.slice(1); // ".example.com"
      return host.endsWith(suffix) && host.length > suffix.length;
    }
    return host === rule.value;
  }
  if (rule.kind === "country") {
    return Boolean(ctx.country) && ctx.country!.toUpperCase() === rule.value;
  }
  const path = ctx.path || "";
  return path === rule.value || path.startsWith(rule.value.endsWith("/") ? rule.value : `${rule.value}/`);
}

export function matchesAnyShield(rules: ShieldRule[], ctx: ShieldContext): ShieldRule | null {
  return rules.find((rule) => ruleMatches(rule, ctx)) || null;
}

function cleanRules(raw: unknown): ShieldRule[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((rule): rule is ShieldRule => Boolean(
    rule && typeof rule === "object"
    && typeof (rule as ShieldRule).id === "string"
    && ["ip", "hostname", "country", "page"].includes((rule as ShieldRule).kind)
    && typeof (rule as ShieldRule).value === "string",
  )).slice(0, MAX_RULES);
}

export async function listShields(websiteId: string): Promise<ShieldRule[]> {
  return cleanRules(await getJsonSetting<unknown>(keyFor(websiteId), []));
}

export async function addShield(websiteId: string, body: Record<string, unknown>) {
  const input = validateShieldInput(body);
  const rules = await listShields(websiteId);
  const existing = rules.find((rule) => rule.kind === input.kind && rule.value === input.value);
  if (existing) return existing;
  if (rules.length >= MAX_RULES) throw badRequest(`A website can have at most ${MAX_RULES} shield rules`);
  const rule: ShieldRule = {
    id: randomUUID(), ...input, createdAt: new Date().toISOString(),
  };
  await saveShields(websiteId, [...rules, rule]);
  return rule;
}

export async function removeShield(websiteId: string, ruleId: string) {
  const rules = await listShields(websiteId);
  const next = rules.filter((rule) => rule.id !== ruleId);
  if (next.length === rules.length) throw badRequest("That shield rule is already gone");
  await saveShields(websiteId, next);
  return { ok: true };
}

// Ingestion reads rules on every event, so keep a short lived copy in
// memory. Saving clears it right away in this process; another process
// picks the change up within the window below.
const CACHE_MS = 15_000;
const cache = new Map<string, { rules: ShieldRule[]; at: number }>();

async function saveShields(websiteId: string, rules: ShieldRule[]) {
  await setJsonSetting(keyFor(websiteId), rules);
  cache.set(websiteId, { rules, at: Date.now() });
}

export async function isShielded(websiteId: string, ctx: ShieldContext): Promise<boolean> {
  const hit = cache.get(websiteId);
  const rules = hit && Date.now() - hit.at < CACHE_MS
    ? hit.rules
    : await listShields(websiteId).catch(() => [] as ShieldRule[]);
  if (rules !== hit?.rules) cache.set(websiteId, { rules, at: Date.now() });
  if (!rules.length) return false;
  return Boolean(matchesAnyShield(rules, ctx));
}
