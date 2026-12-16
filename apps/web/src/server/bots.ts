// Bot detection, traffic exclusions and network fields for ingestion.
//
// Detection is layered and scored, so one weak signal never blocks a
// visitor on its own:
//   1. user agent lists, with AI crawlers and AI agents named apart
//   2. request headers that real browsers send and scripts forget
//   3. browser signals the tracker reports (webdriver and friends)
//   4. ASN and network type, when a trusted proxy or geo database
//      supplies them
//   5. request rate from one visitor identity
// A named bot in the user agent is enough on its own. Everything else
// adds to a score, and the site level (off, basic, strict) sets the
// bar. Local hostnames are never bots, that is a developer testing.
//
// Exclusions are the site owner's own lists: addresses, CIDR ranges,
// ASNs, query parameters, user agent text, paths, hostnames and
// countries, plus an allowed-origins list and trusted addresses that
// skip bot detection. Excluded and bot traffic is stored separately
// by ingestion, never mixed into sessions and events.
//
// This module is pure: no database, no imports. Ingestion feeds it
// plain values and stores the verdict.

export type BotCategory =
  | "ai-crawler"
  | "ai-agent"
  | "search-engine"
  | "social-preview"
  | "monitoring"
  | "seo-tool"
  | "generic-bot"
  | "headless"
  | "datacenter"
  | "suspicious-headers"
  | "browser-signal"
  | "rate-anomaly"
  | "excluded"
  | "origin-not-allowed";

export type BotVerdict = {
  isBot: boolean;
  category: BotCategory | null;
  reason: string | null;
  score: number;
  signals: string[];
};

export type BotConfig = {
  // off: no detection. basic: named bots plus strong signals.
  // strict: weak signals count more, datacenter networks count alone.
  level: "off" | "basic" | "strict";
  // separate: bot traffic goes to the bot table only.
  // flag: bots are stored as flagged sessions, the older behaviour,
  // for owners who turn the bot filter off and want them counted.
  mode: "separate" | "flag";
  storeBotEvents: boolean;
  excludeIps: string[];
  excludeAsns: number[];
  excludeQueryParams: string[];
  excludeUserAgents: string[];
  excludePaths: string[];
  excludeHostnames: string[];
  excludeCountries: string[];
  allowedOrigins: string[];
  trustedIps: string[];
  datacenterAsns: number[];
  // Requests per minute from one visitor identity before the rate
  // layer calls it an anomaly. Zero turns the layer off.
  rateLimitPerMinute: number;
};

export const DEFAULT_BOT_CONFIG: BotConfig = {
  level: "basic",
  mode: "separate",
  storeBotEvents: true,
  excludeIps: [],
  excludeAsns: [],
  excludeQueryParams: [],
  excludeUserAgents: [],
  excludePaths: [],
  excludeHostnames: [],
  excludeCountries: [],
  allowedOrigins: [],
  trustedIps: [],
  datacenterAsns: [],
  rateLimitPerMinute: 600,
};

const MAX_LIST = 100;
const MAX_ITEM = 300;

function stringList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const value = item.trim().slice(0, MAX_ITEM);
    if (value && !out.includes(value)) out.push(value);
    if (out.length >= MAX_LIST) break;
  }
  return out;
}

function asnList(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const out: number[] = [];
  for (const item of raw) {
    const value = typeof item === "string"
      ? Number(item.replace(/^as/i, ""))
      : Number(item);
    if (Number.isInteger(value) && value > 0 && value < 4294967296
      && !out.includes(value)) {
      out.push(value);
    }
    if (out.length >= MAX_LIST) break;
  }
  return out;
}

export function parseBotConfig(raw: unknown): BotConfig {
  const config = { ...DEFAULT_BOT_CONFIG };
  if (!raw || typeof raw !== "object") return config;
  const input = raw as Record<string, unknown>;
  if (input.level === "off" || input.level === "basic" || input.level === "strict") {
    config.level = input.level;
  }
  if (input.enabled === false) config.level = "off";
  if (input.mode === "separate" || input.mode === "flag") config.mode = input.mode;
  if (typeof input.storeBotEvents === "boolean") {
    config.storeBotEvents = input.storeBotEvents;
  }
  config.excludeIps = stringList(input.excludeIps ?? input.excludedIps);
  config.excludeAsns = asnList(input.excludeAsns ?? input.excludedAsns);
  config.excludeQueryParams = stringList(
    input.excludeQueryParams ?? input.excludedQueryParams);
  config.excludeUserAgents = stringList(
    input.excludeUserAgents ?? input.excludedUserAgents);
  config.excludePaths = stringList(input.excludePaths ?? input.excludedPaths);
  config.excludeHostnames = stringList(
    input.excludeHostnames ?? input.excludedHostnames)
    .map((host) => host.toLowerCase());
  config.excludeCountries = stringList(
    input.excludeCountries ?? input.excludedCountries)
    .map((code) => code.toUpperCase())
    .filter((code) => /^[A-Z]{2}$/.test(code));
  config.allowedOrigins = stringList(input.allowedOrigins)
    .map((origin) => origin.toLowerCase());
  config.trustedIps = stringList(input.trustedIps);
  config.datacenterAsns = asnList(input.datacenterAsns);
  const rate = Number(input.rateLimitPerMinute);
  if (Number.isFinite(rate) && rate >= 0) {
    config.rateLimitPerMinute = Math.min(100000, Math.round(rate));
  }
  return config;
}

// Tracker settings the server enforces. The tracker script reads the
// same choices from its tag attributes, so a page that never loads
// the script, or a caller posting by hand, still meets the rules.
export type TrackerConfig = {
  autocapture: {
    buttons: boolean;
    forms: boolean;
    inputChange: boolean;
    copy: boolean;
    rageClicks: boolean;
  };
  skipPaths: string[];
  maskPaths: string[];
  // true: hash routes count as pages. false: hash routes are folded
  // back to the plain path. null: keep whatever the tracker sent.
  hashRouting: boolean | null;
  // Query parameters kept on stored page urls. null keeps all,
  // an empty list keeps none.
  queryParams: string[] | null;
  debounceMs: number;
  maskSelectors: string[];
  blockSelectors: string[];
};

export const DEFAULT_TRACKER_CONFIG: TrackerConfig = {
  autocapture: {
    buttons: false, forms: false, inputChange: false,
    copy: false, rageClicks: false,
  },
  skipPaths: [],
  maskPaths: [],
  hashRouting: null,
  queryParams: null,
  debounceMs: 0,
  maskSelectors: [],
  blockSelectors: [],
};

export function parseTrackerConfig(raw: unknown): TrackerConfig {
  const config: TrackerConfig = {
    ...DEFAULT_TRACKER_CONFIG,
    autocapture: { ...DEFAULT_TRACKER_CONFIG.autocapture },
  };
  if (!raw || typeof raw !== "object") return config;
  const input = raw as Record<string, unknown>;
  const auto = input.autocapture;
  if (auto && typeof auto === "object") {
    const flags = auto as Record<string, unknown>;
    for (const key of Object.keys(config.autocapture) as
      (keyof TrackerConfig["autocapture"])[]) {
      if (typeof flags[key] === "boolean") config.autocapture[key] = flags[key];
    }
  }
  config.skipPaths = stringList(input.skipPaths);
  config.maskPaths = stringList(input.maskPaths);
  if (typeof input.hashRouting === "boolean") {
    config.hashRouting = input.hashRouting;
  }
  if (Array.isArray(input.queryParams)) {
    config.queryParams = stringList(input.queryParams)
      .map((name) => name.toLowerCase());
  } else if (input.queryParams === "none") {
    config.queryParams = [];
  }
  const debounce = Number(input.debounceMs);
  if (Number.isFinite(debounce) && debounce >= 0) {
    config.debounceMs = Math.min(10000, Math.round(debounce));
  }
  config.maskSelectors = stringList(input.maskSelectors);
  config.blockSelectors = stringList(input.blockSelectors);
  return config;
}

// Path patterns shared by skip, mask and exclusion lists. A pattern
// is a plain path prefix, a wildcard path where * stands for one
// segment and ** for the rest, or a regular expression written
// between slashes. Patterns are owner supplied, so compiling is
// guarded: overlong or invalid patterns simply never match.
export function matchPathPattern(pattern: string, path: string): boolean {
  if (!pattern || pattern.length > MAX_ITEM || !path) return false;
  if (pattern.length > 2 && pattern.startsWith("/") && pattern.endsWith("/")
    && pattern.lastIndexOf("/") > 0) {
    return regexMatches(pattern.slice(1, -1), path);
  }
  if (pattern.includes("*")) {
    const rooted = pattern.startsWith("/") ? pattern : `/${pattern}`;
    const source = rooted.split("/").slice(1).map((segment) => {
      if (segment === "**") return "(?:/.*)?";
      if (segment === "*") return "/[^/]+";
      return `/${escapeRegExp(segment).replace(/\\\*/g, "[^/]*")}`;
    }).join("");
    return regexMatches(`^${source}$`, path);
  }
  const prefix = pattern.startsWith("/") ? pattern : `/${pattern}`;
  return path === prefix
    || path.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function regexMatches(source: string, value: string): boolean {
  if (source.length > MAX_ITEM) return false;
  // Nested quantifiers are the classic slow pattern shape. Owner
  // patterns have no need for them, so they are refused outright
  // instead of risking a stuck ingestion request.
  if (/(\([^)]*[+*][^)]*\))[+*]/.test(source)) return false;
  try {
    return new RegExp(source).test(value.slice(0, 1000));
  } catch {
    return false;
  }
}

export function matchesAnyPattern(patterns: string[], path: string): boolean {
  return patterns.some((pattern) => matchPathPattern(pattern, path));
}

// Rewrites a path through the first matching mask pattern. Wildcard
// segments become a literal *, so /users/123 reports as /users/*
// and personal identifiers in paths stay out of the reports.
export function maskPath(patterns: string[], path: string): string {
  for (const pattern of patterns) {
    if (!matchPathPattern(pattern, path)) continue;
    if (pattern.includes("*") && !pattern.endsWith("/")) {
      return pattern.slice(0, MAX_ITEM);
    }
    if (pattern.length > 2 && pattern.startsWith("/") && pattern.endsWith("/")) {
      return "/*";
    }
    const prefix = pattern.startsWith("/") ? pattern : `/${pattern}`;
    return `${prefix.replace(/\/$/, "")}/*`;
  }
  return path;
}

// Address matching for exclusion and trusted lists. Entries are a
// single address or a CIDR range, IPv4 or IPv6.
function normalizeIp(raw: string): string {
  let ip = raw.trim().toLowerCase().replace(/^\[|\]$/g, "");
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) ip = mapped[1];
  return ip;
}

function ipToBigInt(ip: string): { value: bigint; bits: number } | null {
  const clean = normalizeIp(ip);
  if (/^\d+\.\d+\.\d+\.\d+$/.test(clean)) {
    const parts = clean.split(".").map(Number);
    if (parts.some((part) => part > 255)) return null;
    return {
      value: parts.reduce((acc, part) => (acc << 8n) + BigInt(part), 0n),
      bits: 32,
    };
  }
  if (!clean.includes(":")) return null;
  const [left, right] = clean.split("::");
  const expand = (groups: string[]) => groups.flatMap((group) => {
    if (!group.includes(".")) return [group];
    const parts = group.split(".").map(Number);
    if (parts.length !== 4 || parts.some((part) => part > 255)) return ["x"];
    return [((parts[0] << 8) + parts[1]).toString(16),
      ((parts[2] << 8) + parts[3]).toString(16)];
  });
  const head = expand(left ? left.split(":") : []);
  const tail = expand(right ? right.split(":") : []);
  const missing = 8 - head.length - tail.length;
  if (missing < 0 || (right === undefined && missing !== 0)) return null;
  const groups = [...head, ...Array(missing).fill("0"), ...tail];
  if (groups.length !== 8
    || groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) return null;
  return {
    value: groups.reduce(
      (acc, group) => (acc << 16n) + BigInt(parseInt(group, 16)), 0n),
    bits: 128,
  };
}

export function ipMatchesEntry(ip: string | null | undefined, entry: string): boolean {
  if (!ip) return false;
  const [address, prefixText, ...rest] = entry.trim().split("/");
  if (rest.length) return false;
  const rule = ipToBigInt(address || "");
  const candidate = ipToBigInt(ip);
  if (!rule || !candidate || rule.bits !== candidate.bits) return false;
  const prefix = prefixText === undefined ? rule.bits : Number(prefixText);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > rule.bits) return false;
  const shift = BigInt(rule.bits - prefix);
  return (rule.value >> shift) === (candidate.value >> shift);
}

export function ipMatchesAny(ip: string | null | undefined, entries: string[]): boolean {
  return entries.some((entry) => ipMatchesEntry(ip, entry));
}

function hostnameMatches(hostname: string, entries: string[]): boolean {
  const host = hostname.toLowerCase().split(":")[0];
  return entries.some((entry) => {
    const rule = entry.toLowerCase().replace(/^https?:\/\//, "").split("/")[0];
    if (rule.startsWith("*.")) {
      const suffix = rule.slice(1);
      return host.endsWith(suffix) && host.length > suffix.length;
    }
    return host === rule;
  });
}

export type ExclusionContext = {
  ip?: string | null;
  asn?: number | null;
  userAgent?: string | null;
  path?: string | null;
  query?: string | null;
  hostname?: string | null;
  country?: string | null;
};

// Returns the exclusion reason when the owner's lists claim this
// request, or null when it passes. Query entries are a parameter
// name, or name=value for one exact value.
export function matchExclusion(
  config: BotConfig, ctx: ExclusionContext,
): string | null {
  if (ctx.ip && ipMatchesAny(ctx.ip, config.excludeIps)) {
    return "excluded address";
  }
  if (ctx.asn && config.excludeAsns.includes(ctx.asn)) {
    return "excluded network";
  }
  if (ctx.country
    && config.excludeCountries.includes(ctx.country.toUpperCase())) {
    return "excluded country";
  }
  if (ctx.hostname && hostnameMatches(ctx.hostname, config.excludeHostnames)) {
    return "excluded hostname";
  }
  if (ctx.path && matchesAnyPattern(config.excludePaths, ctx.path)) {
    return "excluded path";
  }
  const ua = (ctx.userAgent || "").toLowerCase();
  if (ua && config.excludeUserAgents.some(
    (needle) => needle && ua.includes(needle.toLowerCase()))) {
    return "excluded user agent";
  }
  if (ctx.query && config.excludeQueryParams.length) {
    const params = new URLSearchParams(ctx.query.replace(/^\?/, ""));
    for (const entry of config.excludeQueryParams) {
      const eq = entry.indexOf("=");
      if (eq === -1) {
        if (params.has(entry)) return "excluded query parameter";
      } else if (params.get(entry.slice(0, eq)) === entry.slice(eq + 1)) {
        return "excluded query parameter";
      }
    }
  }
  return null;
}

// Allowed origins: entries are a hostname, a *.hostname wildcard or
// a full origin. An empty list allows every origin. The check uses
// the Origin header host when present and falls back to the page
// hostname the tracker reported, so server side sends with no Origin
// header are judged by the hostname they claim.
export function isOriginAllowed(
  config: BotConfig,
  origin: string | null | undefined,
  hostname: string | null | undefined,
): boolean {
  if (!config.allowedOrigins.length) return true;
  let host = "";
  if (origin) {
    try {
      host = new URL(origin).hostname.toLowerCase();
    } catch {
      host = origin.toLowerCase().replace(/^https?:\/\//, "").split("/")[0];
    }
  }
  if (!host && hostname) host = hostname.toLowerCase().split(":")[0];
  if (!host) return false;
  return hostnameMatches(host, config.allowedOrigins);
}

export function isTrustedIp(config: BotConfig, ip: string | null | undefined): boolean {
  return Boolean(ip) && ipMatchesAny(ip, config.trustedIps);
}

// Named user agents. AI crawlers fetch pages to train or index for
// AI answers. AI agents fetch a page because a person asked an
// assistant about it. The split matters for the bots report, so the
// two lists stay apart.
const AI_CRAWLERS = [
  "gptbot", "oai-searchbot", "claudebot", "anthropic-ai",
  "perplexitybot", "google-extended", "applebot-extended", "ccbot",
  "bytespider", "amazonbot", "meta-externalagent", "meta-externalfetcher",
  "cohere-ai", "cohere-training-data-crawler", "diffbot", "imagesiftbot",
  "timpibot", "youbot", "duckassistbot", "mistralai-user",
  "ai2bot", "ai2bot-dolma", "allenai", "omgili", "omgilibot",
  "webzio-extended", "kangaroo bot", "petalbot", "semrushbot-ocob",
  "dataforseobot", "qualifiedbot", "proximic", "friendlycrawler",
  "icc-crawler", "scrapy", "firecrawl", "jinaai", "readerlm",
];
const AI_AGENTS = [
  "chatgpt-user", "claude-user", "claude-web", "perplexity-user",
  "meta-ai", "gemini-deep-research", "google-agent", "openai-agent",
  "browser-use", "genspark-agent", "felo-agent",
  "andibot", "kagibot", "phindbot", "you-agent",
];
const SEARCH_ENGINES = [
  "googlebot", "bingbot", "duckduckbot", "yandexbot", "baiduspider",
  "applebot", "slurp", "sogou", "exabot", "facebot", "ia_archiver",
  "archive.org_bot", "seznambot", "naverbot", "yeti", "mojeekbot",
  "bravebot", "qwantbot", "ecosiabot", "startpagebot", "kagi",
  "search.marcia", "teoma", "gigabot", "msnbot", "adidxbot",
];
const SOCIAL_PREVIEW = [
  "facebookexternalhit", "twitterbot", "linkedinbot", "slackbot",
  "discordbot", "telegrambot", "whatsapp", "pinterestbot",
  "redditbot", "skypeuripreview", "vkshare", "embedly", "quora link preview",
  "showyoubot", "outbrain", "iframely", "mastodon", "bluesky",
];
const MONITORING = [
  "pingdom", "uptimerobot", "statuscake", "newrelic", "datadog",
  "gtmetrix", "lighthouse", "pagespeed", "webpagetest", "site24x7",
  "hetrixtools", "freshping", "ohdear", "betteruptime", "checkly",
  "grafana", "prometheus", "zabbix", "nagios", "sentry",
];
const SEO_TOOLS = [
  "ahrefsbot", "semrushbot", "mj12bot", "dotbot", "rogerbot",
  "screaming frog", "sitebulb", "serpstatbot", "blexbot", "megaindex",
  "seokicks", "linkdexbot", "sistrix", "majestic", "coccocbot",
  "dataforseo", "seranking", "spyfu", "similarweb",
];
const HEADLESS = [
  "headlesschrome", "headless", "phantomjs", "puppeteer", "playwright",
  "selenium", "webdriver", "cypress", "nightmare", "slimerjs",
  "wkhtmltopdf",
];
const GENERIC_BOT = /bot|crawler|spider|crawl|scraper|fetch|httpclient|python-requests|python-urllib|curl\/|wget\/|go-http-client|okhttp|axios|node-fetch|libwww|java\/|apache-httpclient|postmanruntime|insomnia/i;

// Networks that mostly host servers, not people. Used as one signal
// among several at basic level, and on its own at strict level,
// because a person on a VPN can also arrive from one of these.
const DATACENTER_ASNS = new Set([
  16509, 14618, 15169, 396982, 8075, 8068, 14061, 63949, 20473,
  24940, 16276, 31898, 45102, 132203, 37963, 55990, 51167, 9009,
  12876, 199524, 212238, 60068, 16265, 54113, 13335, 209242,
]);

export type BrowserSignals = {
  webdriver?: boolean;
  languages?: number;
  hardwareConcurrency?: number;
  maxTouchPoints?: number;
  plugins?: number;
  screenWidth?: number;
  screenHeight?: number;
  timezone?: string;
  brands?: string[];
  connectionType?: string;
};

// Keeps only the signal fields ingestion understands, with sane
// types and sizes. Anything else a caller sends is dropped here.
export function sanitizeSignals(raw: unknown): BrowserSignals {
  const out: BrowserSignals = {};
  if (!raw || typeof raw !== "object") return out;
  const input = raw as Record<string, unknown>;
  if (typeof input.webdriver === "boolean") out.webdriver = input.webdriver;
  const number = (value: unknown, max: number) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0
      ? Math.min(max, Math.round(parsed)) : undefined;
  };
  out.languages = number(input.languages, 100);
  out.hardwareConcurrency = number(input.hardwareConcurrency, 1024);
  out.maxTouchPoints = number(input.maxTouchPoints, 100);
  out.plugins = number(input.plugins, 100);
  out.screenWidth = number(input.screenWidth, 20000);
  out.screenHeight = number(input.screenHeight, 20000);
  if (typeof input.timezone === "string") {
    out.timezone = input.timezone.slice(0, 64);
  }
  if (Array.isArray(input.brands)) {
    out.brands = input.brands
      .filter((brand): brand is string => typeof brand === "string")
      .map((brand) => brand.slice(0, 64))
      .slice(0, 10);
  }
  if (typeof input.connectionType === "string") {
    out.connectionType = input.connectionType.slice(0, 32);
  }
  for (const key of Object.keys(out) as (keyof BrowserSignals)[]) {
    if (out[key] === undefined) delete out[key];
  }
  return out;
}

export type BotInput = {
  userAgent?: string | null;
  // Header lookup, case insensitive names. Ingestion passes the
  // request headers, tests pass a plain function.
  header?: (name: string) => string | null;
  signals?: BrowserSignals;
  asn?: number | null;
  usageType?: string | null;
  // Requests from this visitor identity in the last minute, when
  // the caller tracks it.
  requestsLastMinute?: number;
  config: BotConfig;
};

function namedCategory(ua: string): { category: BotCategory; name: string } | null {
  const lists: [BotCategory, string[]][] = [
    ["ai-crawler", AI_CRAWLERS],
    ["ai-agent", AI_AGENTS],
    ["search-engine", SEARCH_ENGINES],
    ["social-preview", SOCIAL_PREVIEW],
    ["monitoring", MONITORING],
    ["seo-tool", SEO_TOOLS],
    ["headless", HEADLESS],
  ];
  for (const [category, names] of lists) {
    const hit = names.find((name) => ua.includes(name));
    if (hit) return { category, name: hit };
  }
  return null;
}

export function classifyBot(input: BotInput): BotVerdict {
  const { config } = input;
  const clean: BotVerdict = {
    isBot: false, category: null, reason: null, score: 0, signals: [],
  };
  if (config.level === "off") return clean;
  const ua = (input.userAgent || "").toLowerCase();
  const signals: string[] = [];
  let score = 0;
  let category: BotCategory | null = null;
  let reason: string | null = null;
  const add = (points: number, signal: string,
    cat: BotCategory, why: string) => {
    score += points;
    signals.push(signal);
    if (!category || points >= 50) {
      category = cat;
      reason = why;
    }
  };

  // Layer 1: user agent.
  if (!ua) {
    add(40, "missing user agent", "generic-bot", "No user agent was sent");
  } else {
    const named = namedCategory(ua);
    if (named) {
      add(100, `known ${named.category}`, named.category,
        `User agent names ${named.name}`);
    } else if (GENERIC_BOT.test(ua)) {
      add(70, "bot-like user agent", "generic-bot",
        "User agent looks like a script or crawler");
    }
  }

  // Layer 2: headers. Real browsers send an accept list and a
  // language list on a page load. Scripts often send neither, or a
  // bare wildcard. Each missing piece is weak on its own.
  const header = input.header || (() => null);
  const accept = header("accept");
  const acceptLanguage = header("accept-language");
  const acceptEncoding = header("accept-encoding");
  if (!acceptLanguage) {
    add(15, "no accept-language", "suspicious-headers",
      "Request sent no language header");
  }
  if (!accept || accept.trim() === "*/*") {
    add(15, "bare accept header", "suspicious-headers",
      "Request sent no browser accept header");
  }
  if (!acceptEncoding) {
    add(10, "no accept-encoding", "suspicious-headers",
      "Request sent no encoding header");
  }
  const secChUa = header("sec-ch-ua");
  if (ua.includes("chrome/") && !ua.includes("android")
    && !ua.includes("headless") && !secChUa) {
    add(10, "chrome without client hints", "suspicious-headers",
      "Chrome user agent without client hint headers");
  }
  if (header("x-requested-with") === "com.pulse.probe") {
    add(50, "probe header", "generic-bot", "Request marked itself as a probe");
  }

  // Layer 3: browser signals from the tracker.
  const browser = input.signals || {};
  if (browser.webdriver) {
    add(80, "webdriver", "browser-signal",
      "Browser reported automation control");
  }
  if (browser.languages === 0) {
    add(15, "no languages", "browser-signal",
      "Browser reported no languages");
  }
  if (browser.hardwareConcurrency === 0) {
    add(10, "no cpu cores", "browser-signal",
      "Browser reported no processor cores");
  }
  if (browser.screenWidth !== undefined && browser.screenWidth <= 1) {
    add(15, "empty screen", "browser-signal",
      "Browser reported an empty screen");
  }
  if (browser.brands && browser.brands.length
    && browser.brands.some((brand) => /headless/i.test(brand))) {
    add(60, "headless brand", "headless",
      "Browser brand list names a headless build");
  }

  // Layer 4: network. A datacenter ASN or a hosting usage type is
  // one signal at basic level and enough on its own when strict.
  const datacenter = Boolean(input.asn
    && (DATACENTER_ASNS.has(input.asn)
      || config.datacenterAsns.includes(input.asn)));
  const hostingUsage = Boolean(input.usageType
    && /hosting|datacenter|data center|vpn|proxy|tor/i.test(input.usageType));
  if (datacenter || hostingUsage) {
    add(config.level === "strict" ? 60 : 25,
      datacenter ? "datacenter network" : "hosting network",
      "datacenter", "Visit came from a hosting network");
  }

  // Layer 5: rate. Far more requests than a person clicking can
  // make, from one visitor identity, inside a minute.
  const limit = config.rateLimitPerMinute;
  const rate = input.requestsLastMinute || 0;
  if (limit > 0 && rate > limit) {
    add(70, "rate anomaly", "rate-anomaly",
      "Visitor sent far more requests than a person can");
  } else if (limit > 0 && rate > limit / 2) {
    add(20, "high request rate", "rate-anomaly",
      "Visitor request rate is unusually high");
  }

  const bar = config.level === "strict" ? 40 : 60;
  const isBot = score >= bar;
  return {
    isBot,
    category: isBot ? category : null,
    reason: isBot ? reason : null,
    score,
    signals,
  };
}

// Sliding window request counter, kept in memory only. Keys are
// hashes the caller makes, never raw addresses, and the map is
// capped so a flood of new identities cannot grow it without bound.
export class RateTracker {
  private hits = new Map<string, number[]>();
  private readonly maxKeys: number;

  constructor(maxKeys = 50000) {
    this.maxKeys = maxKeys;
  }

  // Records one request and returns how many this key made inside
  // the window, including this one.
  record(key: string, windowMs: number, now = Date.now()): number {
    let list = this.hits.get(key);
    if (!list) {
      if (this.hits.size >= this.maxKeys) {
        // Drop the oldest inserted keys to make room.
        let dropped = 0;
        for (const oldest of this.hits.keys()) {
          this.hits.delete(oldest);
          dropped += 1;
          if (dropped >= 1000) break;
        }
      }
      list = [];
      this.hits.set(key, list);
    }
    const cutoff = now - windowMs;
    while (list.length && list[0] <= cutoff) list.shift();
    list.push(now);
    // A single key never needs more history than the largest limit
    // anyone would set, so cap the list itself as well.
    if (list.length > 100000) list.splice(0, list.length - 100000);
    return list.length;
  }

  count(key: string, windowMs: number, now = Date.now()): number {
    const list = this.hits.get(key);
    if (!list) return 0;
    const cutoff = now - windowMs;
    return list.filter((at) => at > cutoff).length;
  }
}

export type NetworkFields = {
  asn: number | null;
  isp: string | null;
  organization: string | null;
  usageType: string | null;
  connectionType: string | null;
};

// Network fields from headers a trusted proxy or geo database sets.
// The caller decides whether headers may be believed at all, and may
// name its own headers through the environment, for example
// PULSE_ASN_HEADER=x-my-asn. Values are cleaned and capped here.
export function networkFromHeaders(
  header: (name: string) => string | null,
  env: Record<string, string | undefined> = {},
): NetworkFields {
  const pick = (envName: string, names: string[]): string | null => {
    const custom = env[envName];
    const ordered = custom ? [custom.toLowerCase(), ...names] : names;
    for (const name of ordered) {
      const value = header(name);
      if (value && value.trim()) return value.trim();
    }
    return null;
  };
  const text = (value: string | null): string | null => {
    if (!value) return null;
    const clean = value.replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ").trim().slice(0, 200);
    return clean || null;
  };
  const asnText = pick("PULSE_ASN_HEADER", [
    "x-pulse-asn", "x-asn", "cf-asn", "x-vercel-ip-as-number",
    "x-vercel-as-number", "x-geo-asn",
  ]);
  const asnNumber = asnText
    ? Number(asnText.replace(/^as/i, "").split(/[\s,]/)[0]) : NaN;
  return {
    asn: Number.isInteger(asnNumber) && asnNumber > 0 ? asnNumber : null,
    isp: text(pick("PULSE_ISP_HEADER", [
      "x-pulse-isp", "x-isp", "cf-isp", "x-vercel-ip-isp", "x-geo-isp",
    ])),
    organization: text(pick("PULSE_ORG_HEADER", [
      "x-pulse-organization", "x-pulse-organisation", "x-organization",
      "x-organisation", "cf-organization", "x-vercel-ip-organization",
      "x-geo-organization", "x-as-org", "x-as-name",
    ])),
    usageType: text(pick("PULSE_USAGE_HEADER", [
      "x-pulse-usage-type", "x-usage-type", "cf-usage-type",
      "x-vercel-ip-usage-type", "x-geo-usage-type",
    ])),
    connectionType: text(pick("PULSE_CONNECTION_HEADER", [
      "x-pulse-connection-type", "x-connection-type", "cf-connection-type",
      "x-vercel-ip-connection-type", "x-geo-connection-type",
    ])),
  };
}
