import assert from "node:assert/strict";
import test from "node:test";
import { PulseReactNative } from "../src/index.js";

test("screen views dedupe, opt-out persists through storage", async () => {
  const calls = [];
  const store = new Map();
  const storage = {
    getItem: async (key) => store.get(key) ?? null,
    setItem: async (key, value) => store.set(key, value),
  };
  const pulse = new PulseReactNative({
    websiteId: "site-1",
    storage,
    flushIntervalMs: 0,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return { ok: true, status: 200, json: async () => [] };
    },
  });
  assert.equal(pulse.screen("Home"), true);
  assert.equal(pulse.screen("Home"), false);
  assert.equal(pulse.screen("Settings"), true);
  pulse.track("tap", { id: "buy" });
  await pulse.flush();
  const items = JSON.parse(calls[0].init.body);
  assert.equal(items[0].payload.url, "/Home");
  assert.equal(items.length, 3);
  await pulse.setOptOutPersisted(true);
  assert.equal(store.get("pulse-opt-out"), "1");
  pulse.screen("Profile");
  await pulse.flush();
  assert.equal(calls.length, 1);
  await pulse.shutdown();
});
