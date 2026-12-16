import assert from "node:assert/strict";
import test from "node:test";
import { createPulsePlugin, createPulseServerHandler } from "../src/index.js";

test("plugin provides pulse and tracks route changes", async () => {
  const calls = [];
  let afterEach;
  const router = { afterEach: (fn) => { afterEach = fn; } };
  const plugin = createPulsePlugin({
    websiteId: "s1", router, flushIntervalMs: 0,
    fetchImpl: async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200, json: async () => ({}) }; },
  });
  let provided;
  const { provide } = plugin({ provide: (name, value) => { provided = [name, value]; } });
  assert.equal(provided[0], "pulse");
  afterEach({ fullPath: "/pricing" });
  await provide.pulse.flush();
  assert.equal(JSON.parse(calls[0].init.body).payload.url, "/pricing");
  await provide.pulse.shutdown();
});

test("server handler forwards to Pulse", async () => {
  let seen;
  const handler = createPulseServerHandler({
    websiteId: "s1", baseUrl: "https://pulse.example.com",
    fetchImpl: async (url, init) => { seen = { url, init }; return { json: async () => ({ ok: true }) }; },
  });
  const result = await handler({ body: { type: "event", payload: {} } });
  assert.deepEqual(result, { ok: true });
  assert.equal(seen.url, "https://pulse.example.com/api/send");
});
