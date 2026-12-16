// Gap stream A tests: bot layers, exclusions, channel classification
// and the tracker script. Run with plain node:
//
//   node apps/web/tests/gap-a-tracker.mjs
//
// The server modules are imported as TypeScript source, which node
// strips types from natively. The tracker runs in a small fake DOM
// so its sends can be inspected without a browser.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import {
  RateTracker, classifyBot, ipMatchesEntry, isOriginAllowed,
  isTrustedIp, maskPath, matchExclusion, matchPathPattern,
  networkFromHeaders, parseBotConfig, parseTrackerConfig,
  sanitizeSignals,
} from "../src/server/bots.ts";
import {
  CHANNELS, classifyChannel, recoverClickIdSource,
} from "../src/server/channels.ts";

let passed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (error) {
    console.error(`FAIL ${name}: ${error.message}`);
    process.exitCode = 1;
  }
}
async function checkAsync(name, fn) {
  try {
    await fn();
    passed += 1;
  } catch (error) {
    console.error(`FAIL ${name}: ${error.message}`);
    process.exitCode = 1;
  }
}

const basic = parseBotConfig({});
const strict = parseBotConfig({ level: "strict" });
const browserHeaders = (name) => ({
  accept: "text/html,application/xhtml+xml",
  "accept-language": "en-GB,en;q=0.9",
  "accept-encoding": "gzip, deflate, br",
  "sec-ch-ua": '"Chromium";v="130"',
}[name] || null);
const chromeUa = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
  + "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

// Bot layers.
check("AI crawler named in user agent", () => {
  const verdict = classifyBot({
    userAgent: "Mozilla/5.0 (compatible; GPTBot/1.2)",
    header: browserHeaders, config: basic,
  });
  assert.equal(verdict.isBot, true);
  assert.equal(verdict.category, "ai-crawler");
});
check("AI agent split from AI crawler", () => {
  const verdict = classifyBot({
    userAgent: "Mozilla/5.0 (compatible; ChatGPT-User/1.0)",
    header: browserHeaders, config: basic,
  });
  assert.equal(verdict.category, "ai-agent");
});
check("search engine and social preview categories", () => {
  assert.equal(classifyBot({
    userAgent: "Googlebot/2.1", header: browserHeaders, config: basic,
  }).category, "search-engine");
  assert.equal(classifyBot({
    userAgent: "facebookexternalhit/1.1",
    header: browserHeaders, config: basic,
  }).category, "social-preview");
});
check("headless browser flagged", () => {
  const verdict = classifyBot({
    userAgent: chromeUa.replace("Chrome/", "HeadlessChrome/"),
    header: browserHeaders, config: basic,
  });
  assert.equal(verdict.isBot, true);
  assert.equal(verdict.category, "headless");
});
check("real chrome with browser headers passes", () => {
  const verdict = classifyBot({
    userAgent: chromeUa, header: browserHeaders,
    signals: { webdriver: false, languages: 2, hardwareConcurrency: 8 },
    config: basic,
  });
  assert.equal(verdict.isBot, false);
});
check("missing headers alone do not block at basic level", () => {
  const verdict = classifyBot({
    userAgent: chromeUa, header: () => null, config: basic,
  });
  assert.equal(verdict.isBot, false);
  assert.ok(verdict.score > 0);
});
check("webdriver signal flags automation", () => {
  const verdict = classifyBot({
    userAgent: chromeUa, header: browserHeaders,
    signals: { webdriver: true }, config: basic,
  });
  assert.equal(verdict.isBot, true);
  assert.equal(verdict.category, "browser-signal");
});
check("datacenter ASN is one signal basic, enough when strict", () => {
  const input = {
    userAgent: chromeUa, header: browserHeaders, asn: 16509,
  };
  assert.equal(classifyBot({ ...input, config: basic }).isBot, false);
  const verdict = classifyBot({ ...input, config: strict });
  assert.equal(verdict.isBot, true);
  assert.equal(verdict.category, "datacenter");
});
check("rate anomaly flags a flood", () => {
  const verdict = classifyBot({
    userAgent: chromeUa, header: browserHeaders,
    requestsLastMinute: 5000, config: basic,
  });
  assert.equal(verdict.isBot, true);
  assert.equal(verdict.category, "rate-anomaly");
});
check("bot detection off means off", () => {
  const verdict = classifyBot({
    userAgent: "GPTBot/1.2", header: () => null,
    config: parseBotConfig({ level: "off" }),
  });
  assert.equal(verdict.isBot, false);
});
check("signals sanitizer drops unknown fields", () => {
  const clean = sanitizeSignals({
    webdriver: true, languages: 3, evil: "x", screenWidth: -5,
    brands: ["Chromium", 42],
  });
  assert.equal(clean.webdriver, true);
  assert.equal(clean.languages, 3);
  assert.equal("evil" in clean, false);
  assert.deepEqual(clean.brands, ["Chromium"]);
});

// Exclusions, origins, trusted addresses.
check("exclusion lists claim matching traffic", () => {
  const config = parseBotConfig({
    excludeIps: ["203.0.113.0/24", "2001:db8::/32"],
    excludeAsns: [64500],
    excludeQueryParams: ["preview", "ref=internal"],
    excludeUserAgents: ["internal-check"],
    excludePaths: ["/admin/*"],
    excludeHostnames: ["*.staging.example.com"],
    excludeCountries: ["xx"],
  });
  assert.equal(matchExclusion(config, { ip: "203.0.113.9" }),
    "excluded address");
  assert.equal(matchExclusion(config, { ip: "2001:db8::1" }),
    "excluded address");
  assert.equal(matchExclusion(config, { asn: 64500 }), "excluded network");
  assert.equal(matchExclusion(config, { query: "?preview=1" }),
    "excluded query parameter");
  assert.equal(matchExclusion(config, { query: "?ref=internal" }),
    "excluded query parameter");
  assert.equal(matchExclusion(config, { query: "?ref=public" }), null);
  assert.equal(matchExclusion(config, { userAgent: "Internal-Check/1" }),
    "excluded user agent");
  assert.equal(matchExclusion(config, { path: "/admin/users" }),
    "excluded path");
  assert.equal(matchExclusion(config,
    { hostname: "app.staging.example.com" }), "excluded hostname");
  assert.equal(matchExclusion(config, { country: "XX" }),
    "excluded country");
  assert.equal(matchExclusion(config, { ip: "198.51.100.4" }), null);
});
check("cidr matching rejects other families and bad entries", () => {
  assert.equal(ipMatchesEntry("203.0.113.9", "203.0.113.9"), true);
  assert.equal(ipMatchesEntry("203.0.113.9", "2001:db8::/32"), false);
  assert.equal(ipMatchesEntry("203.0.113.9", "not-an-ip"), false);
  assert.equal(ipMatchesEntry("203.0.113.9", "203.0.113.0/33"), false);
});
check("allowed origins and trusted addresses", () => {
  const config = parseBotConfig({
    allowedOrigins: ["example.com", "*.shop.example.com"],
    trustedIps: ["192.0.2.10", "198.51.100.0/24"],
  });
  assert.equal(isOriginAllowed(config, "https://example.com", null), true);
  assert.equal(isOriginAllowed(config, "https://a.shop.example.com", null),
    true);
  assert.equal(isOriginAllowed(config, "https://evil.example.net", null),
    false);
  assert.equal(isOriginAllowed(config, null, "example.com"), true);
  assert.equal(isOriginAllowed(parseBotConfig({}), "https://x.test", null),
    true);
  assert.equal(isTrustedIp(config, "192.0.2.10"), true);
  assert.equal(isTrustedIp(config, "198.51.100.77"), true);
  assert.equal(isTrustedIp(config, "203.0.113.1"), false);
});
check("bot config lists are capped", () => {
  const config = parseBotConfig({
    excludePaths: Array.from({ length: 500 }, (_, i) => `/p${i}`),
    excludeAsns: ["AS64500", "junk", -1],
  });
  assert.equal(config.excludePaths.length, 100);
  assert.deepEqual(config.excludeAsns, [64500]);
});
check("path patterns: prefix, wildcard, regex, mask", () => {
  assert.equal(matchPathPattern("/admin", "/admin/users"), true);
  assert.equal(matchPathPattern("/admin", "/administrator"), false);
  assert.equal(matchPathPattern("/users/*", "/users/123"), true);
  assert.equal(matchPathPattern("/users/*", "/users/123/posts"), false);
  assert.equal(matchPathPattern("/users/**", "/users/123/posts"), true);
  assert.equal(matchPathPattern("^/order-\\d+$", "/order-42"), false);
  assert.equal(matchPathPattern("/^\\/order-\\d+$/", "/order-42"), true);
  assert.equal(matchPathPattern("/[/", "/x"), false);
  assert.equal(maskPath(["/users/*"], "/users/123"), "/users/*");
  assert.equal(maskPath(["/admin"], "/admin/panel"), "/admin/*");
  assert.equal(maskPath(["/users/*"], "/about"), "/about");
});
check("network fields from headers with env override", () => {
  const headers = {
    "x-my-asn": "AS64500", "x-isp": "Example ISP",
    "x-organization": "Example Org", "x-usage-type": "hosting",
    "x-connection-type": "broadband",
  };
  const network = networkFromHeaders(
    (name) => headers[name] || null, { PULSE_ASN_HEADER: "x-my-asn" });
  assert.equal(network.asn, 64500);
  assert.equal(network.isp, "Example ISP");
  assert.equal(network.organization, "Example Org");
  assert.equal(network.usageType, "hosting");
  assert.equal(network.connectionType, "broadband");
});
check("rate tracker counts inside the window only", () => {
  const tracker = new RateTracker();
  assert.equal(tracker.record("a", 60000, 1000), 1);
  assert.equal(tracker.record("a", 60000, 2000), 2);
  assert.equal(tracker.record("a", 60000, 100000), 1);
  assert.equal(tracker.count("missing", 60000, 1000), 0);
});
check("tracker config parsing", () => {
  const config = parseTrackerConfig({
    autocapture: { buttons: true, copy: true },
    skipPaths: ["/admin"], queryParams: "none", debounceMs: 250,
    hashRouting: true,
  });
  assert.equal(config.autocapture.buttons, true);
  assert.equal(config.autocapture.forms, false);
  assert.deepEqual(config.queryParams, []);
  assert.equal(config.debounceMs, 250);
  assert.equal(config.hashRouting, true);
});

// Channels.
check("exactly 29 channels, all distinct", () => {
  assert.equal(CHANNELS.length, 29);
  assert.equal(new Set(CHANNELS).size, 29);
});
check("channel classification across the board", () => {
  const cases = [
    [{}, "Direct"],
    [{ referrerDomain: "www.google.com" }, "Organic Search"],
    [{ query: "?gclid=abc" }, "Paid Search"],
    [{ query: "?msclkid=abc" }, "Paid Search"],
    [{ referrerDomain: "www.facebook.com" }, "Organic Social"],
    [{ query: "?fbclid=abc" }, "Paid Social"],
    [{ query: "?ttclid=abc" }, "Paid Social"],
    [{ referrerDomain: "www.youtube.com" }, "Organic Video"],
    [{ utmSource: "youtube", utmMedium: "paid-video" }, "Paid Video"],
    [{ referrerDomain: "www.amazon.in" }, "Organic Shopping"],
    [{ query: "?srsltid=abc" }, "Organic Shopping"],
    [{ utmSource: "google", utmMedium: "paid-shopping" }, "Paid Shopping"],
    [{ utmSource: "newsletter", utmMedium: "email" }, "Email"],
    [{ query: "?mc_cid=abc" }, "Email"],
    [{ utmSource: "twilio", utmMedium: "sms" }, "SMS"],
    [{ utmSource: "app", utmMedium: "push" }, "Push Notifications"],
    [{ query: "?dclid=abc" }, "Display"],
    [{ utmSource: "partner", utmMedium: "affiliate" }, "Affiliate"],
    [{ referrerDomain: "open.spotify.com" }, "Audio"],
    [{ referrerDomain: "chatgpt.com" }, "AI Assistant"],
    [{ referrerDomain: "claude.ai" }, "AI Assistant"],
    [{ referrerDomain: "www.perplexity.ai" }, "AI Search"],
    [{ utmSource: "chatgpt", utmMedium: "cpc" }, "Paid AI"],
    [{ utmSource: "perplexity", utmMedium: "paid" }, "Paid AI"],
    [{ referrerDomain: "news.google.com" }, "Organic News"],
    [{ referrerDomain: "maps.google.com" }, "Organic Maps"],
    [{ referrerDomain: "www.indeed.com" }, "Organic Jobs"],
    [{ referrerDomain: "stackoverflow.com" }, "Organic Forums"],
    [{ utmSource: "google", utmMedium: "performance-max" },
      "Cross-network"],
    [{ referrerDomain: "some-blog.example" }, "Referral"],
    [{ utmSource: "partner-site", utmMedium: "banner-ads" }, "Paid Other"],
  ];
  for (const [input, expected] of cases) {
    assert.equal(classifyChannel(input).channel, expected,
      JSON.stringify(input));
  }
});
check("click id recovery fills source, UTM wins over it", () => {
  const recovered = recoverClickIdSource("?gclid=xyz&utm_source=bing");
  assert.equal(recovered.source, "google");
  const result = classifyChannel({
    utmSource: "bing", utmMedium: "organic", query: "?gclid=xyz",
  });
  assert.equal(result.source, "bing");
  assert.equal(result.channel, "Organic Search");
  const paid = classifyChannel({ query: "?gclid=xyz" });
  assert.equal(paid.source, "google");
  assert.equal(paid.medium, "cpc");
  assert.equal(paid.clickId, "gclid");
  assert.equal(paid.isPaid, true);
  assert.equal(classifyChannel({ referrerDomain: "chatgpt.com" }).isAi,
    true);
});

// Tracker in a fake DOM.
const trackerSource = readFileSync(
  new URL("../public/script.js", import.meta.url), "utf8");

function matchesSelector(el, selector) {
  return selector.split(",").some((part) => {
    const piece = part.trim();
    if (piece.startsWith(".")) {
      return (el.attrs.class || "").split(/\s+/).includes(piece.slice(1));
    }
    if (piece.startsWith("#")) return el.id === piece.slice(1);
    const attr = piece.match(/^(?:([a-z]+))?\[([^\]=]+)(?:='([^']*)')?\]$/i);
    if (attr) {
      if (attr[1] && el.tagName.toLowerCase() !== attr[1].toLowerCase()) {
        return false;
      }
      if (!(attr[2] in el.attrs)) return false;
      return attr[3] === undefined || el.attrs[attr[2]] === attr[3];
    }
    return el.tagName.toLowerCase() === piece.toLowerCase();
  });
}

class FakeElement {
  constructor(tag, attrs = {}, text = "", parent = null) {
    this.tagName = tag.toUpperCase();
    this.attrs = { ...attrs };
    this.innerText = text;
    this.textContent = text;
    this.parent = parent;
    this.id = attrs.id || "";
    this.disabled = Boolean(attrs.disabled);
    this.readOnly = Boolean(attrs.readonly);
    this.attributes = Object.entries(this.attrs)
      .map(([name, value]) => ({ name, value }));
  }

  getAttribute(name) {
    return name in this.attrs ? this.attrs[name] : null;
  }

  hasAttribute(name) {
    return name in this.attrs;
  }

  closest(selector) {
    let node = this;
    while (node) {
      if (matchesSelector(node, selector)) return node;
      node = node.parent;
    }
    return null;
  }
}

function loadTracker(attrs = {}, url = "https://shop.example.com/pricing") {
  const sends = [];
  const listeners = { window: {}, document: {} };
  const storage = new Map();
  const location = new URL(url);
  const script = new FakeElement("script", {
    "data-website-id": "site-1", ...attrs,
  });
  script.src = "https://pulse.example.com/script.js";
  const document = {
    currentScript: script,
    referrer: "",
    title: "Pricing",
    readyState: "complete",
    visibilityState: "visible",
    documentElement: { scrollHeight: 2000 },
    body: { scrollHeight: 2000 },
    addEventListener(name, fn) {
      (listeners.document[name] ||= []).push(fn);
    },
  };
  const history = {
    pushState(state, title, next) {
      const parsed = new URL(next, location.href);
      location.href = parsed.href;
    },
    replaceState(state, title, next) {
      const parsed = new URL(next, location.href);
      location.href = parsed.href;
    },
  };
  const window = {
    name: "",
    innerHeight: 800,
    scrollY: 0,
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
    addEventListener(name, fn) {
      (listeners.window[name] ||= []).push(fn);
    },
    getSelection: () => "copied secret text here",
  };
  const context = vm.createContext({
    window, document, location, history,
    navigator: {
      language: "en-GB", doNotTrack: "0", webdriver: false,
      languages: ["en-GB"], hardwareConcurrency: 8, maxTouchPoints: 0,
      plugins: [], connection: { effectiveType: "4g" },
    },
    screen: { width: 1440, height: 900 },
    fetch: (sendUrl, options) => {
      sends.push({ url: sendUrl, body: JSON.parse(options.body) });
      return Promise.resolve({
        json: () => Promise.resolve({ cache: "cache-1" }),
      });
    },
    performance: {
      getEntriesByType: () => [{
        domainLookupStart: 10, domainLookupEnd: 30,
        secureConnectionStart: 50, connectStart: 40, connectEnd: 90,
        requestStart: 100, responseEnd: 300, domInteractive: 500,
        domContentLoadedEventStart: 520, domContentLoadedEventEnd: 540,
        loadEventEnd: 900,
      }],
    },
    requestAnimationFrame: (fn) => fn(),
    setTimeout, clearTimeout, URL, URLSearchParams, Intl, console,
  });
  window.window = window;
  vm.runInContext(trackerSource, context);
  const fire = (where, name, event) => {
    for (const fn of listeners[where][name] || []) fn(event);
  };
  return { sends, window, document, location, history, storage, fire };
}

const pageviews = (sends) => sends.filter(
  (send) => send.body.type === "event" && !send.body.payload.name);
const named = (sends, name) => sends.filter(
  (send) => send.body.payload.name === name);

await checkAsync("tracker sends a pageview with signals and timing", async () => {
  const { sends } = loadTracker();
  assert.equal(pageviews(sends).length, 1);
  assert.equal(pageviews(sends)[0].url,
    "https://pulse.example.com/api/send");
  assert.equal(pageviews(sends)[0].body.payload.signals.webdriver, false);
  assert.equal(pageviews(sends)[0].body.payload.timing.dnsMs, 20);
  assert.equal(pageviews(sends)[0].body.payload.timing.tlsMs, 40);
  const performance = sends.filter((send) => send.body.type === "performance");
  assert.equal(performance.length, 1);
  assert.equal(performance[0].body.payload.timing.fullLoadMs, 900);
  assert.equal(performance[0].body.payload.timing.renderMs, 200);
});

await checkAsync("namespace instances stay apart and opt out alone", async () => {
  const { sends, window, storage } = loadTracker({
    "data-namespace": "shopPulse",
  });
  assert.ok(window.shopPulse);
  assert.equal(window.pulse, undefined);
  window.shopPulse.optOut();
  assert.equal(storage.get("pulse-opt-out:shopPulse"), "1");
  const before = sends.length;
  window.shopPulse.track("after-opt-out");
  assert.equal(sends.length, before);
  window.shopPulse.optIn();
  window.shopPulse.track("back-in");
  assert.equal(named(sends, "back-in").length, 1);
});

await checkAsync("skip, mask and query controls shape the pageview", async () => {
  const skipped = loadTracker(
    { "data-skip-paths": "/admin/*" }, "https://shop.example.com/admin/x");
  assert.equal(pageviews(skipped.sends).length, 0);

  const masked = loadTracker(
    { "data-mask-paths": "/users/*", "data-query-params": "utm_source" },
    "https://shop.example.com/users/123?token=secret&utm_source=news");
  const url = pageviews(masked.sends)[0].body.payload.url;
  assert.ok(url.includes("/users/*"), url);
  assert.ok(url.includes("utm_source=news"), url);
  assert.ok(!url.includes("secret"), url);
});

await checkAsync("first-party proxy and api url endpoints", async () => {
  const proxy = loadTracker({ "data-proxy-path": "/pulse" });
  assert.equal(proxy.sends[0].url, "https://shop.example.com/pulse/api/send");
  const api = loadTracker({
    "data-api-url": "https://collect.example.net/ingest",
  });
  assert.equal(api.sends[0].url, "https://collect.example.net/ingest");
  const insecure = loadTracker({
    "data-api-url": "http://collect.example.net/ingest",
  });
  assert.equal(insecure.sends[0].url,
    "https://pulse.example.com/api/send");
});

await checkAsync("autocapture buttons scrub labels, honour mask and block", async () => {
  const { sends, fire } = loadTracker({ "data-autocapture": "buttons" });
  const plain = new FakeElement("button", {}, "Email me at a@b.example.com");
  fire("document", "click", { target: plain, pageX: 10, pageY: 10 });
  const clicks = named(sends, "button-click");
  assert.equal(clicks.length, 1);
  assert.ok(!JSON.stringify(clicks).includes("a@b.example.com"));

  const maskedParent = new FakeElement("div", { "data-pulse-mask": "" });
  const masked = new FakeElement("button", {}, "Secret label", maskedParent);
  fire("document", "click", { target: masked, pageX: 10, pageY: 10 });
  const second = named(sends, "button-click")[1];
  assert.equal(second.body.payload.data.label, undefined);
  assert.equal(second.body.payload.data.masked, true);

  const blockedParent = new FakeElement("div", { "data-pulse-block": "" });
  const blocked = new FakeElement("button", {}, "Nope", blockedParent);
  fire("document", "click", { target: blocked, pageX: 10, pageY: 10 });
  assert.equal(named(sends, "button-click").length, 2);
});

await checkAsync("autocapture is opt in by default", async () => {
  const { sends, fire } = loadTracker();
  const button = new FakeElement("button", {}, "Buy");
  fire("document", "click", { target: button, pageX: 1, pageY: 1 });
  assert.equal(named(sends, "button-click").length, 0);
});

await checkAsync("form interaction and input change send no values", async () => {
  const { sends, fire } = loadTracker({
    "data-autocapture": "forms,input,copy",
  });
  const form = new FakeElement("form", { id: "checkout" });
  const email = new FakeElement("input",
    { type: "email", name: "email", value: "person@example.com" },
    "", form);
  email.value = "person@example.com";
  fire("document", "focusin", { target: email });
  fire("document", "change", { target: email });
  const password = new FakeElement("input",
    { type: "password", value: "hunter2" }, "", form);
  password.value = "hunter2";
  fire("document", "focusin", { target: password });
  fire("document", "change", { target: password });
  fire("document", "copy", {});
  const all = JSON.stringify(sends);
  assert.ok(!all.includes("person@example.com"), "field value leaked");
  assert.ok(!all.includes("hunter2"), "password leaked");
  assert.ok(!all.includes("copied secret"), "copied text leaked");
  assert.equal(named(sends, "form-interaction").length, 1);
  assert.equal(named(sends, "form-interaction")[0]
    .body.payload.data.fieldType, "email");
  assert.equal(named(sends, "input-change").length, 1);
  assert.equal(named(sends, "text-copy")[0]
    .body.payload.data.sizeBucket, "20-99");
});

await checkAsync("declarative events and rage clicks", async () => {
  const { sends, fire } = loadTracker({ "data-autocapture": "rage" });
  const cta = new FakeElement("div", {
    "data-pulse-event": "signup", "data-pulse-event-plan": "pro",
  }, "Start");
  for (let i = 0; i < 3; i++) {
    fire("document", "click", { target: cta, pageX: 123, pageY: 456 });
  }
  assert.equal(named(sends, "signup").length, 3);
  assert.equal(named(sends, "signup")[0].body.payload.data.plan, "pro");
  const rage = named(sends, "rage-click");
  assert.equal(rage.length, 1);
  assert.equal(rage[0].body.payload.data.x, 120);
});

await checkAsync("hash routing and debounce coalesce pageviews", async () => {
  const hashed = loadTracker(
    { "data-hash-routing": "true" }, "https://shop.example.com/app#/home");
  hashed.location.hash = "#/settings";
  hashed.location.href = "https://shop.example.com/app#/settings";
  hashed.fire("window", "hashchange", {});
  assert.equal(pageviews(hashed.sends).length, 2);

  const debounced = loadTracker({ "data-debounce-ms": "30" });
  debounced.history.pushState({}, "", "/a");
  debounced.fire("window", "popstate", {});
  debounced.history.pushState({}, "", "/b");
  await new Promise((resolve) => setTimeout(resolve, 60));
  // Initial pageview plus one debounced navigation, not two.
  assert.equal(pageviews(debounced.sends).length, 2);
  assert.ok(pageviews(debounced.sends)[1].body.payload.url.endsWith("/b"));
});

console.log(`gap-a-tracker: ${passed} checks passed`);
if (process.exitCode) console.error("gap-a-tracker: failures above");
