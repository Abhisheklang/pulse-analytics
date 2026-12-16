import assert from "node:assert/strict";
import test from "node:test";
import { createPulseClient, createPulseProxyHandler, pageviewFromRequest, pulseScriptProps } from "../src/index.js";

test("script props carry website and host", () => {
  const props = pulseScriptProps({ websiteId: "s1", baseUrl: "https://pulse.example.com/" });
  assert.equal(props.src, "https://pulse.example.com/script.js");
  assert.equal(props["data-website-id"], "s1");
});

test("pageview from a middleware-shaped request", async () => {
  const calls = [];
  const pulse = createPulseClient({
    websiteId: "s1", flushIntervalMs: 0,
    fetchImpl: async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200, json: async () => ({}) }; },
  });
  pageviewFromRequest(pulse, {
    nextUrl: { href: "https://shop.example.com/pricing" },
    headers: new Headers({ referer: "https://google.example/", "accept-language": "en-US,en" }),
  });
  await pulse.flush();
  const payload = JSON.parse(calls[0].init.body).payload;
  assert.equal(payload.url, "https://shop.example.com/pricing");
  assert.equal(payload.language, "en-US");
  await pulse.shutdown();
});

test("proxy forwards body, never cookies", async () => {
  let seen;
  const POST = createPulseProxyHandler({
    websiteId: "s1", baseUrl: "https://pulse.example.com",
    fetchImpl: async (url, init) => { seen = { url, init }; return new Response("{}", { status: 200 }); },
  });
  const request = new Request("https://shop.example.com/api/pulse", {
    method: "POST", body: JSON.stringify({ type: "event", payload: {} }),
    headers: { cookie: "session=secret", "user-agent": "TestBrowser" },
  });
  const response = await POST(request);
  assert.equal(response.status, 200);
  assert.equal(seen.url, "https://pulse.example.com/api/send");
  assert.equal(seen.init.headers.cookie, undefined);
  assert.equal(seen.init.headers["user-agent"], "TestBrowser");
});
