import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { createPulseClient, pulseErrorHandler, pulseMiddleware } from "../src/index.js";

function fakePulse(calls) {
  return createPulseClient({
    websiteId: "s1", flushIntervalMs: 0,
    fetchImpl: async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200, json: async () => ({}) }; },
  });
}

test("middleware records a pageview on finish", async () => {
  const calls = [];
  const pulse = fakePulse(calls);
  const middleware = pulseMiddleware({ pulse });
  const res = new EventEmitter();
  res.statusCode = 200;
  let nexted = false;
  middleware(
    { method: "GET", originalUrl: "/pricing", headers: { host: "shop.example.com", "accept-language": "en-US" } },
    res, () => { nexted = true; });
  assert.equal(nexted, true);
  res.emit("finish");
  await pulse.flush();
  const payload = JSON.parse(calls[0].init.body).payload;
  assert.equal(payload.url, "https://shop.example.com/pricing");
  assert.equal(payload.status, 200);
  assert.equal(typeof payload.data.durationMs, "number");
  await pulse.shutdown();
});

test("error handler records and forwards the error", async () => {
  const calls = [];
  const pulse = fakePulse(calls);
  const handler = pulseErrorHandler({ pulse });
  const error = new Error("boom");
  let forwarded;
  handler(error, { originalUrl: "/x" }, { statusCode: 500 }, (e) => { forwarded = e; });
  assert.equal(forwarded, error);
  await pulse.flush();
  const payload = JSON.parse(calls[0].init.body).payload;
  assert.equal(payload.name, "server-error");
  assert.equal(payload.data.message, "boom");
  await pulse.shutdown();
});
