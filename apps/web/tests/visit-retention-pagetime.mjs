// Visit split, page-time and retention identity checks.
// Run with plain node:
//
//   node apps/web/tests/visit-retention-pagetime.mjs
//
// The pure server helpers are imported as TypeScript source. The
// tracker runs in a small fake DOM with a controllable clock so the
// heartbeat, visibility pause and page-hide flush can be proven
// without waiting real seconds. Retention merging itself is covered
// against the live server in the API pass, since it is SQL over
// sessions; here the identity rule it relies on is pinned through the
// ingestion sanitizer and visit resolution.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { VISIT_GAP_MS, resolveVisitId } from "../src/server/visit.ts";
import {
  PAGE_TIME_CAP_SECONDS, sanitizeReservedEvent,
} from "../src/server/reserved-events.ts";

let passed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`ok - ${name}`);
  } catch (error) {
    console.error(`FAIL ${name}: ${error.message}`);
    process.exitCode = 1;
  }
}

const sessionId = "11111111-1111-4111-a111-111111111111";
const visitA = "22222222-2222-4222-a222-222222222222";
const t0 = Date.parse("2026-12-16T10:59:00Z");

// The reported bug: a fresh page load minutes later, in the next
// clock hour, used to start a new visit. The last stored event now
// decides, so the visit continues.
check("fresh load minutes later in next clock hour keeps the visit", () => {
  const visit = resolveVisitId({
    sessionId, now: t0 + 5 * 60 * 1000, cached: null,
    lastEvent: { visitId: visitA, at: t0 },
  });
  assert.equal(visit, visitA);
});

check("return after 30 quiet minutes starts a new visit", () => {
  const visit = resolveVisitId({
    sessionId, now: t0 + VISIT_GAP_MS + 1000, cached: null,
    lastEvent: { visitId: visitA, at: t0 },
  });
  assert.notEqual(visit, visitA);
});

check("exactly 30 minutes still counts as the same visit", () => {
  const visit = resolveVisitId({
    sessionId, now: t0 + VISIT_GAP_MS, cached: null,
    lastEvent: { visitId: visitA, at: t0 },
  });
  assert.equal(visit, visitA);
});

check("fresh cache token keeps the visit without a lookup", () => {
  const visit = resolveVisitId({
    sessionId, now: t0 + 60 * 1000,
    cached: { websiteId: "w", sessionId, visitId: visitA, iat: t0 },
    lastEvent: null,
  });
  assert.equal(visit, visitA);
});

check("stale cache token falls back to last activity in another tab", () => {
  const visit = resolveVisitId({
    sessionId, now: t0 + 40 * 60 * 1000,
    cached: { websiteId: "w", sessionId, visitId: visitA, iat: t0 },
    lastEvent: { visitId: visitA, at: t0 + 35 * 60 * 1000 },
  });
  assert.equal(visit, visitA);
});

check("two tabs returning after a gap land in one new visit", () => {
  const input = {
    sessionId, cached: null,
    lastEvent: { visitId: visitA, at: t0 },
  };
  const one = resolveVisitId({ ...input, now: t0 + VISIT_GAP_MS + 1000 });
  const two = resolveVisitId({ ...input, now: t0 + VISIT_GAP_MS + 2000 });
  assert.equal(one, two);
  assert.notEqual(one, visitA);
});

check("first ever event mints a stable first visit", () => {
  const one = resolveVisitId({
    sessionId, now: t0, cached: null, lastEvent: null,
  });
  const two = resolveVisitId({
    sessionId, now: t0 + 1000, cached: null, lastEvent: null,
  });
  assert.equal(one, two);
});

// Page-time sanitizer: only cumulative seconds and the page view id
// survive, clamped to the cap. Anything else a caller sends is dropped.
check("page-time keeps only seconds and page view id", () => {
  const clean = sanitizeReservedEvent("page-time", {
    seconds: 42.6, pageViewId: "abc-123_XYZ",
    title: "Secret page", password: "hunter2", value: "typed text",
  });
  assert.deepEqual(clean, { seconds: 43, pageViewId: "abc-123_XYZ" });
});

check("page-time seconds are clamped to the cap and floor", () => {
  assert.equal(
    sanitizeReservedEvent("page-time", { seconds: 999999 }).seconds,
    PAGE_TIME_CAP_SECONDS);
  assert.equal(
    sanitizeReservedEvent("page-time", { seconds: -5 }).seconds, 0);
  assert.deepEqual(
    sanitizeReservedEvent("page-time", { seconds: "lots" }), {});
  assert.deepEqual(sanitizeReservedEvent("page-time", {}), {});
});

check("page-time page view id is scrubbed and capped", () => {
  const clean = sanitizeReservedEvent("page-time", {
    seconds: 5, pageViewId: "a b/c<script>" + "x".repeat(200),
  });
  assert.ok(!/[<>/ ]/.test(clean.pageViewId));
  assert.ok(clean.pageViewId.length <= 64);
});

// Tracker heartbeat in a fake DOM with a controllable clock.
const trackerSource = readFileSync(
  new URL("../public/script.js", import.meta.url), "utf8");

function loadTracker(attrs = {}) {
  const sends = [];
  const listeners = { window: {}, document: {} };
  const storage = new Map();
  const location = new URL("https://shop.example.com/pricing");
  let clock = Date.parse("2026-12-16T11:00:00Z");
  const intervals = [];
  const script = {
    tagName: "SCRIPT",
    src: "https://pulse.example.com/script.js",
    getAttribute(name) {
      const all = { "data-website-id": "site-1", ...attrs };
      return name in all ? all[name] : null;
    },
  };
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
      location.href = new URL(next, location.href).href;
    },
    replaceState(state, title, next) {
      location.href = new URL(next, location.href).href;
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
    getSelection: () => "",
  };
  class FakeDate extends Date {
    static now() { return clock; }
  }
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
    performance: { getEntriesByType: () => [] },
    requestAnimationFrame: (fn) => fn(),
    setTimeout, clearTimeout, URL, URLSearchParams, Intl, console,
    Date: FakeDate,
    setInterval: (fn, ms) => {
      intervals.push({ fn, ms, cleared: false });
      return intervals.length;
    },
    clearInterval: (id) => {
      if (intervals[id - 1]) intervals[id - 1].cleared = true;
    },
  });
  window.window = window;
  vm.runInContext(trackerSource, context);
  const fire = (where, name, event = {}) => {
    for (const fn of listeners[where][name] || []) fn(event);
  };
  return {
    sends, window, document, location, history, storage, fire, intervals,
    advance(ms) { clock += ms; },
    beat() {
      for (const interval of intervals) {
        if (!interval.cleared) interval.fn();
      }
    },
  };
}

const pageTimes = (sends) => sends.filter(
  (send) => send.body.payload.name === "page-time");

check("heartbeat sends cumulative visible seconds every 15s", () => {
  const t = loadTracker();
  assert.equal(t.intervals.length, 1);
  assert.equal(t.intervals[0].ms, 15000);
  t.advance(15000);
  t.beat();
  assert.equal(pageTimes(t.sends).length, 1);
  assert.equal(pageTimes(t.sends)[0].body.payload.data.seconds, 15);
  assert.ok(pageTimes(t.sends)[0].body.payload.data.pageViewId);
  t.advance(15000);
  t.beat();
  assert.equal(pageTimes(t.sends).length, 2);
  assert.equal(pageTimes(t.sends)[1].body.payload.data.seconds, 30);
  assert.equal(
    pageTimes(t.sends)[0].body.payload.data.pageViewId,
    pageTimes(t.sends)[1].body.payload.data.pageViewId);
});

check("hidden time does not count and hide flushes the reading", () => {
  const t = loadTracker();
  t.advance(20000);
  t.document.visibilityState = "hidden";
  t.fire("document", "visibilitychange");
  assert.equal(pageTimes(t.sends).length, 1);
  assert.equal(pageTimes(t.sends)[0].body.payload.data.seconds, 20);
  // Ten hidden minutes add nothing.
  t.advance(10 * 60 * 1000);
  t.beat();
  assert.equal(pageTimes(t.sends).length, 1);
  t.document.visibilityState = "visible";
  t.fire("document", "visibilitychange");
  t.advance(15000);
  t.beat();
  const last = pageTimes(t.sends).at(-1);
  assert.equal(last.body.payload.data.seconds, 35);
});

check("pagehide sends the final reading for the last page", () => {
  const t = loadTracker();
  t.advance(47000);
  t.fire("window", "pagehide");
  const last = pageTimes(t.sends).at(-1);
  assert.equal(last.body.payload.data.seconds, 47);
});

check("SPA navigation flushes old page and starts a new page view", () => {
  const t = loadTracker();
  t.advance(30000);
  t.history.pushState({}, "", "/features");
  const flushed = pageTimes(t.sends).at(-1);
  assert.equal(flushed.body.payload.data.seconds, 30);
  assert.ok(flushed.body.payload.url.includes("/pricing"));
  t.advance(15000);
  t.beat();
  const next = pageTimes(t.sends).at(-1);
  assert.equal(next.body.payload.data.seconds, 15);
  assert.ok(next.body.payload.url.includes("/features"));
  assert.notEqual(
    next.body.payload.data.pageViewId,
    flushed.body.payload.data.pageViewId);
});

check("heartbeat caps at one hour and stops", () => {
  const t = loadTracker();
  t.advance(3600 * 1000 + 60000);
  t.beat();
  const last = pageTimes(t.sends).at(-1);
  assert.equal(last.body.payload.data.seconds, PAGE_TIME_CAP_SECONDS);
  assert.equal(t.intervals[0].cleared, true);
});

check("opt-out stops heartbeats and data-page-time=false disables", () => {
  const t = loadTracker();
  t.window.pulse.optOut();
  t.advance(30000);
  t.beat();
  t.fire("window", "pagehide");
  assert.equal(pageTimes(t.sends).length, 0);

  const off = loadTracker({ "data-page-time": "false" });
  assert.equal(off.intervals.length, 0);
  off.advance(30000);
  off.fire("window", "pagehide");
  assert.equal(pageTimes(off.sends).length, 0);
});

console.log(`\n${passed} checks passed`);
if (process.exitCode) console.error("some checks failed");
