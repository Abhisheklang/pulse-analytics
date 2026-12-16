import assert from "node:assert/strict";
import test from "node:test";
import { Pulse, hashRatio } from "../src/index.js";

function fakeFetch(handler) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return handler(url, init, calls.length);
  };
  return { calls, fetchImpl };
}

function ok(body = {}) {
  return { ok: true, status: 200, json: async () => body };
}

test("pageview, event, identify, group, revenue and AI batch together", async () => {
  const { calls, fetchImpl } = fakeFetch(() => ok([{ cache: "tok" }]));
  const pulse = new Pulse({
    websiteId: "site-1", baseUrl: "https://pulse.example.com/",
    apiKey: "key-1", fetchImpl, flushIntervalMs: 0,
  });
  pulse.pageview({ url: "https://shop.example.com/pricing", title: "Pricing" });
  pulse.identify("user-9", { plan: "pro" });
  pulse.group("company", "acme", { seats: 12 });
  pulse.track("signup", { source: "docs" });
  pulse.revenue(49, { currency: "EUR" });
  pulse.aiGeneration({ model: "m1", promptTokens: 10, completionTokens: 5 });
  const result = await pulse.flush();
  assert.deepEqual(result, { sent: 6, dropped: 0 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://pulse.example.com/api/batch");
  assert.equal(calls[0].init.credentials, "omit");
  assert.equal(calls[0].init.headers["x-pulse-api-key"], "key-1");
  const items = JSON.parse(calls[0].init.body);
  assert.equal(items[0].payload.website, "site-1");
  assert.equal(items[0].payload.hostname, "shop.example.com");
  assert.equal(items[1].type, "identify");
  assert.equal(items[1].payload.id, "user-9");
  assert.equal(items[2].payload.name, "group-identify");
  assert.equal(items[3].payload.data.groupId, "acme");
  assert.equal(items[4].payload.data.revenue, 49);
  assert.equal(items[4].payload.data.currency, "EUR");
  assert.equal(items[5].payload.data.totalTokens, 15);
  await pulse.shutdown();
});

test("opt-out drops the queue and sends nothing", async () => {
  const { calls, fetchImpl } = fakeFetch(() => ok());
  const pulse = new Pulse({ websiteId: "s", fetchImpl, flushIntervalMs: 0 });
  pulse.track("a");
  pulse.optOut();
  pulse.track("b");
  assert.deepEqual(await pulse.flush(), { sent: 0, dropped: 0 });
  assert.equal(calls.length, 0);
  assert.equal(await pulse.evaluateFlag("x"), null);
  await pulse.shutdown();
});

test("retries on 500 then succeeds, cache token is reused", async () => {
  const { calls, fetchImpl } = fakeFetch((url, init, n) => (
    n === 1
      ? { ok: false, status: 500, json: async () => ({}) }
      : ok({ cache: "tok-2" })
  ));
  const pulse = new Pulse({
    websiteId: "s", fetchImpl, flushIntervalMs: 0, retryBaseMs: 1,
  });
  pulse.track("a");
  assert.deepEqual(await pulse.flush(), { sent: 1, dropped: 0 });
  assert.equal(calls.length, 2);
  pulse.track("b");
  await pulse.flush();
  assert.equal(JSON.parse(calls[2].init.body).payload.cache, "tok-2");
  await pulse.shutdown();
});

test("flag evaluation is deterministic and records one exposure", async () => {
  const config = {
    experiments: [{
      key: "checkout",
      variants: [{ name: "control", weight: 50 }, { name: "treatment", weight: 50 }],
    }],
  };
  const { calls, fetchImpl } = fakeFetch((url) => (
    url.includes("/experiments/config") ? ok(config) : ok({})
  ));
  const pulse = new Pulse({ websiteId: "s", fetchImpl, flushIntervalMs: 0 });
  const first = await pulse.evaluateFlag("checkout", { distinctId: "u1" });
  const second = await pulse.evaluateFlag("checkout", { distinctId: "u1" });
  assert.equal(first, second);
  assert.ok(["control", "treatment"].includes(first));
  assert.equal(await pulse.evaluateFlag("missing"), null);
  await pulse.flush();
  const sends = calls.filter((c) => c.url.endsWith("/api/send"));
  assert.equal(sends.length, 1);
  assert.equal(JSON.parse(sends[0].init.body).payload.name, "experiment-exposure");
  assert.ok(hashRatio("x") >= 0 && hashRatio("x") < 1);
  await pulse.shutdown();
});

test("flushAt triggers a send without a manual flush", async () => {
  const { calls, fetchImpl } = fakeFetch(() => ok([]));
  const pulse = new Pulse({
    websiteId: "s", fetchImpl, flushIntervalMs: 0, flushAt: 2,
  });
  pulse.track("a");
  pulse.track("b");
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(calls.length, 1);
  await pulse.shutdown();
});
