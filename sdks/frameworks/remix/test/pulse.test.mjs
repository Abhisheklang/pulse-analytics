import assert from "node:assert/strict";
import test from "node:test";
import { createPulseClient, createPulseResourceRoute, trackLocationChange } from "../src/index.js";

test("location change becomes a pageview", async () => {
  const calls = [];
  const pulse = createPulseClient({
    websiteId: "s1", flushIntervalMs: 0,
    fetchImpl: async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200, json: async () => ({}) }; },
  });
  trackLocationChange(pulse, { pathname: "/pricing", search: "?utm_source=x" }, { hostname: "shop.example.com" });
  await pulse.flush();
  const payload = JSON.parse(calls[0].init.body).payload;
  assert.equal(payload.url, "/pricing?utm_source=x");
  assert.equal(payload.hostname, "shop.example.com");
  await pulse.shutdown();
});

test("resource route forwards without cookies", async () => {
  let seen;
  const action = createPulseResourceRoute({
    websiteId: "s1", baseUrl: "https://pulse.example.com",
    fetchImpl: async (url, init) => { seen = { url, init }; return new Response("{}", { status: 200 }); },
  });
  const request = new Request("https://shop.example.com/pulse", {
    method: "POST", body: "{}", headers: { cookie: "session=secret" },
  });
  const response = await action({ request });
  assert.equal(response.status, 200);
  assert.equal(seen.init.headers.cookie, undefined);
});
