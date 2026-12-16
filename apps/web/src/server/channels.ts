// Channel classification for a landing touch.
//
// One place decides which of the 29 channels a visit belongs to, from
// the referrer, the UTM tags and the ad click ids in the landing URL.
// Click ids recover a source and medium when the link carries no UTM
// tags, which is how most ad platforms send traffic by default. AI
// assistants and AI answer engines get their own channels, split from
// paid AI placements, so AI referrals can be reported on their own.
//
// This module is pure: no database, no imports. Ingestion stores the
// result on the session, and reports can reuse the same rules.

export const CHANNELS = [
  "Direct",
  "Organic Search",
  "Paid Search",
  "Organic Social",
  "Paid Social",
  "Organic Video",
  "Paid Video",
  "Organic Shopping",
  "Paid Shopping",
  "Email",
  "SMS",
  "Push Notifications",
  "Display",
  "Paid Other",
  "Referral",
  "Affiliate",
  "Audio",
  "AI Assistant",
  "Paid AI",
  "AI Search",
  "Organic News",
  "Paid News",
  "Organic Maps",
  "Paid Maps",
  "Organic Jobs",
  "Paid Jobs",
  "Organic Forums",
  "Paid Forums",
  "Cross-network",
] as const;

export type Channel = (typeof CHANNELS)[number];

export type ChannelInput = {
  referrerDomain?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  // Landing query string, with or without the leading question mark,
  // or a plain record of parameter names to values.
  query?: string | Record<string, string | undefined> | null;
};

export type ChannelResult = {
  channel: Channel;
  // Source and medium after click-id recovery. Null when nothing in
  // the touch names a source.
  source: string | null;
  medium: string | null;
  // The click id parameter that recovered the source, if any.
  clickId: string | null;
  isAi: boolean;
  isPaid: boolean;
};

// Ad click ids and the source and medium they stand for. The medium
// values here are the ones the channel rules below understand.
const CLICK_IDS: Record<string, { source: string; medium: string }> = {
  gclid: { source: "google", medium: "cpc" },
  gbraid: { source: "google", medium: "cpc" },
  wbraid: { source: "google", medium: "cpc" },
  gad_source: { source: "google", medium: "cpc" },
  dclid: { source: "google", medium: "display" },
  msclkid: { source: "bing", medium: "cpc" },
  yclid: { source: "yandex", medium: "cpc" },
  fbclid: { source: "facebook", medium: "paid-social" },
  igshid: { source: "instagram", medium: "social" },
  ttclid: { source: "tiktok", medium: "paid-social" },
  twclid: { source: "twitter", medium: "paid-social" },
  li_fat_id: { source: "linkedin", medium: "paid-social" },
  epik: { source: "pinterest", medium: "paid-social" },
  sccid: { source: "snapchat", medium: "paid-social" },
  rdt_cid: { source: "reddit", medium: "paid-social" },
  qclid: { source: "quora", medium: "paid-social" },
  srsltid: { source: "google", medium: "organic-shopping" },
  mc_cid: { source: "mailchimp", medium: "email" },
  mc_eid: { source: "mailchimp", medium: "email" },
  _hsenc: { source: "hubspot", medium: "email" },
  _hsmi: { source: "hubspot", medium: "email" },
  vero_id: { source: "vero", medium: "email" },
  oly_enc_id: { source: "olympus", medium: "email" },
  pk_campaign: { source: "matomo", medium: "campaign" },
  hsa_acc: { source: "hubspot", medium: "cpc" },
};

export function parseQuery(
  query: ChannelInput["query"],
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!query) return out;
  if (typeof query === "object") {
    for (const [key, value] of Object.entries(query)) {
      if (typeof value === "string" && value) out[key.toLowerCase()] = value;
    }
    return out;
  }
  const text = query.startsWith("?") ? query.slice(1) : query;
  for (const pair of text.split("&")) {
    if (!pair) continue;
    const eq = pair.indexOf("=");
    const rawKey = eq === -1 ? pair : pair.slice(0, eq);
    const rawValue = eq === -1 ? "" : pair.slice(eq + 1);
    try {
      const key = decodeURIComponent(rawKey.replace(/\+/g, " ")).toLowerCase();
      const value = decodeURIComponent(rawValue.replace(/\+/g, " "));
      if (key && value && !(key in out)) out[key] = value;
    } catch {
      // A malformed pair is ignored, the rest still counts.
    }
  }
  return out;
}

// Recovers source and medium from a click id in the landing query.
// Returns null when the query carries no known click id.
export function recoverClickIdSource(
  query: ChannelInput["query"],
): { source: string; medium: string; clickId: string } | null {
  const params = parseQuery(query);
  for (const [param, value] of Object.entries(params)) {
    const known = CLICK_IDS[param];
    if (known && value) return { ...known, clickId: param };
  }
  return null;
}

// Referrer host suffixes by family. A host matches when it equals a
// suffix or ends with it after a dot, so subdomains count.
const AI_ASSISTANT_HOSTS = [
  "chatgpt.com", "chat.openai.com", "claude.ai", "gemini.google.com",
  "copilot.microsoft.com", "meta.ai", "grok.com", "x.ai",
  "chat.deepseek.com", "deepseek.com", "kimi.com", "kimi.moonshot.cn",
  "chat.mistral.ai", "poe.com", "duck.ai", "huggingface.co",
  "character.ai", "pi.ai", "you.com",
];
const AI_SEARCH_HOSTS = [
  "perplexity.ai", "phind.com", "kagi.com", "search.brave.com",
  "exa.ai", "genspark.ai", "felo.ai", "andisearch.com", "komo.ai",
];
const SEARCH_HOSTS = [
  "google.", "bing.com", "duckduckgo.com", "yahoo.", "yandex.",
  "baidu.com", "ecosia.org", "startpage.com", "search.aol.com",
  "naver.com", "seznam.cz", "qwant.com", "mojeek.com", "sogou.com",
  "brave.com", "lycos.com", "ask.com", "swisscows.com",
];
const SOCIAL_HOSTS = [
  "facebook.com", "instagram.com", "twitter.com", "x.com", "t.co",
  "linkedin.com", "lnkd.in", "pinterest.", "reddit.com", "threads.net",
  "mastodon.social", "bsky.app", "snapchat.com", "discord.com",
  "discord.gg", "telegram.org", "t.me", "whatsapp.com", "quora.com",
  "tumblr.com", "vk.com", "weibo.com", "medium.com", "dev.to",
  "news.ycombinator.com", "producthunt.com", "github.com",
];
const VIDEO_HOSTS = [
  "youtube.com", "youtu.be", "vimeo.com", "tiktok.com", "twitch.tv",
  "dailymotion.com", "rumble.com", "bilibili.com", "netflix.com",
];
const SHOPPING_HOSTS = [
  "amazon.", "ebay.", "etsy.com", "walmart.com", "target.com",
  "bestbuy.com", "aliexpress.com", "flipkart.com", "myntra.com",
  "shopify.com", "shopping.google.",
];
const NEWS_HOSTS = [
  "news.google.", "flipboard.com", "apple.news", "msn.com",
  "bbc.", "cnn.com", "nytimes.com", "theguardian.com",
  "reuters.com", "apnews.com", "inshorts.com",
];
const MAPS_HOSTS = [
  "maps.google.", "maps.apple.com",
  "openstreetmap.org", "mapquest.com", "here.com", "waze.com",
];
const JOBS_HOSTS = [
  "indeed.", "glassdoor.", "naukri.com", "wellfound.com",
  "ziprecruiter.com", "monster.", "seek.com", "angel.co",
];
const FORUM_HOSTS = [
  "stackoverflow.com", "stackexchange.com", "discourse.", "phpbb.",
  "vbulletin.", "groups.google.com",
];
const AUDIO_HOSTS = [
  "spotify.com", "podcasts.apple.com", "soundcloud.com", "anchor.fm",
  "music.youtube.com", "deezer.com", "audible.",
];
const EMAIL_HOSTS = [
  "mail.google.com", "outlook.live.com", "outlook.office.com",
  "mail.yahoo.com", "proton.me", "mail.proton.me",
];

function hostMatches(host: string, suffixes: string[]): boolean {
  return suffixes.some((suffix) => {
    if (suffix.endsWith(".")) return host.startsWith(suffix) || host.includes(`.${suffix}`);
    if (suffix.includes("/")) return host.startsWith(suffix.split("/")[0]);
    return host === suffix || host.endsWith(`.${suffix}`);
  });
}

// Source names that mean an AI product, for UTM tagged links.
const AI_SOURCES = [
  "chatgpt", "openai", "claude", "anthropic", "perplexity", "gemini",
  "copilot", "meta-ai", "meta_ai", "grok", "deepseek", "kimi",
  "mistral", "poe", "phind", "you.com", "duck.ai", "kagi", "exa",
  "genspark", "character.ai", "huggingface",
];
const SEARCH_SOURCES = [
  "google", "bing", "duckduckgo", "yahoo", "yandex", "baidu",
  "ecosia", "brave", "startpage", "naver", "qwant", "mojeek",
];
const SOCIAL_SOURCES = [
  "facebook", "instagram", "twitter", "x", "linkedin", "pinterest",
  "reddit", "threads", "mastodon", "bluesky", "snapchat", "discord",
  "telegram", "whatsapp", "quora", "tumblr", "tiktok",
];
const VIDEO_SOURCES = ["youtube", "vimeo", "twitch", "dailymotion", "rumble"];
const SHOPPING_SOURCES = ["amazon", "ebay", "etsy", "walmart", "flipkart", "shopping"];
const NEWS_SOURCES = ["google-news", "googlenews", "flipboard", "apple-news", "msn"];
const MAPS_SOURCES = ["google-maps", "googlemaps", "apple-maps", "maps"];
const JOBS_SOURCES = ["indeed", "glassdoor", "naukri", "wellfound", "ziprecruiter"];
const FORUM_SOURCES = ["stackoverflow", "stackexchange", "discourse"];
const AUDIO_SOURCES = ["spotify", "soundcloud", "apple-podcasts", "podcast"];

const PAID_MEDIUMS = new Set([
  "cpc", "ppc", "paid", "paidsearch", "paid-search", "sem", "search-ads",
  "paid-social", "paidsocial", "social-ads", "paid-video", "paid-shopping",
  "display", "banner", "cpm", "cpv", "retargeting", "remarketing",
  "paid-news", "paid-maps", "paid-jobs", "paid-forums", "paid-ai",
  "sponsored", "ad", "ads", "advertising", "performance-max", "pmax",
  "cross-network", "discovery", "demand-gen",
]);

function clean(value: string | null | undefined): string {
  return String(value || "").trim().toLowerCase().slice(0, 200);
}

function hostOf(domain: string | null | undefined): string {
  let host = clean(domain);
  host = host.replace(/^https?:\/\//, "").split("/")[0].split(":")[0];
  return host.replace(/^www\./, "");
}

function sourceFamily(source: string): string | null {
  if (!source) return null;
  const bare = source.replace(/\.(com|ai|net|org|io)$/, "");
  const has = (list: string[]) => list.includes(source) || list.includes(bare);
  if (has(AI_SOURCES)) return "ai";
  if (has(SEARCH_SOURCES)) return "search";
  if (has(SOCIAL_SOURCES)) return "social";
  if (has(VIDEO_SOURCES)) return "video";
  if (has(SHOPPING_SOURCES)) return "shopping";
  if (has(NEWS_SOURCES)) return "news";
  if (has(MAPS_SOURCES)) return "maps";
  if (has(JOBS_SOURCES)) return "jobs";
  if (has(FORUM_SOURCES)) return "forums";
  if (has(AUDIO_SOURCES)) return "audio";
  return null;
}

function hostFamily(host: string): string | null {
  if (!host) return null;
  if (hostMatches(host, AI_ASSISTANT_HOSTS)) return "ai-assistant";
  if (hostMatches(host, AI_SEARCH_HOSTS)) return "ai-search";
  if (hostMatches(host, MAPS_HOSTS)) return "maps";
  if (hostMatches(host, NEWS_HOSTS)) return "news";
  if (hostMatches(host, VIDEO_HOSTS)) return "video";
  if (hostMatches(host, SHOPPING_HOSTS)) return "shopping";
  if (hostMatches(host, JOBS_HOSTS)) return "jobs";
  if (hostMatches(host, FORUM_HOSTS)) return "forums";
  if (hostMatches(host, AUDIO_HOSTS)) return "audio";
  if (hostMatches(host, EMAIL_HOSTS)) return "email";
  if (hostMatches(host, SOCIAL_HOSTS)) return "social";
  if (hostMatches(host, SEARCH_HOSTS)) return "search";
  return "referral";
}

const PAID_BY_FAMILY: Record<string, Channel> = {
  search: "Paid Search",
  social: "Paid Social",
  video: "Paid Video",
  shopping: "Paid Shopping",
  news: "Paid News",
  maps: "Paid Maps",
  jobs: "Paid Jobs",
  forums: "Paid Forums",
  ai: "Paid AI",
  "ai-assistant": "Paid AI",
  "ai-search": "Paid AI",
};
const ORGANIC_BY_FAMILY: Record<string, Channel> = {
  search: "Organic Search",
  social: "Organic Social",
  video: "Organic Video",
  shopping: "Organic Shopping",
  news: "Organic News",
  maps: "Organic Maps",
  jobs: "Organic Jobs",
  forums: "Organic Forums",
  ai: "AI Assistant",
  "ai-assistant": "AI Assistant",
  "ai-search": "AI Search",
  audio: "Audio",
  email: "Email",
  referral: "Referral",
};

export function classifyChannel(input: ChannelInput): ChannelResult {
  const params = parseQuery(input.query);
  const recovered = recoverClickIdSource(params);
  // UTM tags win over a recovered click id, the click id only fills
  // the gaps the link left empty.
  const source = clean(input.utmSource) || clean(params.utm_source)
    || recovered?.source || null;
  const medium = clean(input.utmMedium) || clean(params.utm_medium)
    || recovered?.medium || null;
  const host = hostOf(input.referrerDomain);
  const family = sourceFamily(source || "") || hostFamily(host);
  const paid = Boolean(medium && (PAID_MEDIUMS.has(medium)
    || /(^|[-_])(paid|cpc|ppc|ads|sponsored|advertising)([-_]|$)/.test(medium)));
  const isAi = family === "ai" || family === "ai-assistant" || family === "ai-search";

  const done = (channel: Channel): ChannelResult => ({
    channel,
    source: source || (host || null),
    medium,
    clickId: recovered?.clickId || null,
    isAi,
    isPaid: paid || channel.startsWith("Paid"),
  });

  if (medium === "cross-network" || medium === "performance-max" || medium === "pmax") {
    return done("Cross-network");
  }
  if (medium === "email" || medium === "e-mail" || medium === "newsletter") {
    return done("Email");
  }
  if (medium === "sms" || medium === "text" || medium === "whatsapp") {
    return done("SMS");
  }
  if (medium === "push" || medium === "push-notification" || medium === "notification") {
    return done("Push Notifications");
  }
  if (medium === "affiliate" || medium === "affiliates" || params.aff_id || params.affid) {
    return done("Affiliate");
  }
  if (medium === "display" || medium === "banner" || medium === "cpm") {
    return done("Display");
  }
  if (medium === "audio" || medium === "podcast") return done("Audio");
  if (medium === "organic-shopping") return done("Organic Shopping");
  if (medium === "organic" || medium === "organic-search") {
    return done(family && ORGANIC_BY_FAMILY[family] ? ORGANIC_BY_FAMILY[family] : "Organic Search");
  }
  if (medium === "social" || medium === "social-media") return done("Organic Social");
  if (medium === "referral") return done("Referral");

  if (paid) {
    // A medium that names its family beats the source family, so a
    // google paid-shopping link is shopping, not search.
    if (medium === "paid-social" || medium === "paidsocial") return done("Paid Social");
    if (medium === "paid-video") return done("Paid Video");
    if (medium === "paid-shopping") return done("Paid Shopping");
    if (medium === "paid-ai") return done("Paid AI");
    if (medium === "paid-news") return done("Paid News");
    if (medium === "paid-maps") return done("Paid Maps");
    if (medium === "paid-jobs") return done("Paid Jobs");
    if (medium === "paid-forums") return done("Paid Forums");
    if (family && PAID_BY_FAMILY[family]) return done(PAID_BY_FAMILY[family]);
    if (["cpc", "ppc", "sem", "paid-search", "paidsearch"].includes(medium || "")) {
      return done("Paid Search");
    }
    return done("Paid Other");
  }

  if (family && ORGANIC_BY_FAMILY[family]) return done(ORGANIC_BY_FAMILY[family]);
  if (source || medium || input.utmCampaign || params.utm_campaign) {
    // A tagged link with no recognisable family is still a campaign
    // visit, not direct. It lands in Referral unless a rule above
    // claimed it, so channel totals always add up.
    return done("Referral");
  }
  if (host) return done("Referral");
  return done("Direct");
}
