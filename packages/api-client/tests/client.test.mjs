import assert from "node:assert/strict";
import { test } from "node:test";
import {
  API_KEY_HEADER,
  API_VERSION,
  DEFAULT_BASE_URL,
  PulseApiError,
  PulseClient,
  isPulseApiError,
  operations,
} from "../dist/esm/index.js";

function fakeFetch(response = { ok: true }) {
  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push({ url: String(url), init });
    const body = response.body ?? JSON.stringify({ ok: true });
    return new Response(body === "" ? null : body, {
      status: response.status ?? 200,
      headers: { "content-type": response.contentType ?? "application/json" },
    });
  };
  return { calls, fetchFn };
}

test("operation table covers the full surface", () => {
  const ids = Object.keys(operations);
  assert.equal(ids.length, 406);
  const byMethod = {};
  for (const op of Object.values(operations)) {
    byMethod[op.method] = (byMethod[op.method] ?? 0) + 1;
    assert.equal(op.operationId.length > 0, true);
    assert.match(op.path, /^\/api\//);
  }
  assert.deepEqual(byMethod, { get: 214, post: 130, delete: 35, put: 17, patch: 10 });
  assert.equal(API_VERSION, "1.2.12");
  assert.equal(DEFAULT_BASE_URL, "http://localhost:3000/api");
  assert.equal(API_KEY_HEADER, "x-pulse-api-key");
});

test("every operation is a method, plus call, withToken and getWebsites", () => {
  const { fetchFn } = fakeFetch();
  const client = new PulseClient({ fetch: fetchFn });
  for (const id of Object.keys(operations)) {
    assert.equal(typeof client[id], "function", id);
  }
  assert.equal(typeof client.call, "function");
  assert.equal(typeof client.withToken, "function");
  assert.equal(typeof client.getWebsites, "function");
});

test("defaults and slash trimming", () => {
  const { fetchFn } = fakeFetch();
  assert.equal(new PulseClient({ fetch: fetchFn }).baseUrl, "http://localhost:3000/api");
  assert.equal(
    new PulseClient({ fetch: fetchFn, baseUrl: "https://example.com/api/" }).baseUrl,
    "https://example.com/api",
  );
});

test("construction throws without any fetch", () => {
  const original = globalThis.fetch;
  globalThis.fetch = undefined;
  try {
    assert.throws(() => new PulseClient(), /fetch/);
  } finally {
    globalThis.fetch = original;
  }
});

test("token goes in the bearer header", async () => {
  const { calls, fetchFn } = fakeFetch();
  const client = new PulseClient({ fetch: fetchFn, token: "tok" });
  await client.listWebsites();
  assert.equal(calls[0].init.headers.authorization, "Bearer tok");
  assert.equal(calls[0].init.headers[API_KEY_HEADER], undefined);
});

test("api key goes in its header and as bearer when no token", async () => {
  const { calls, fetchFn } = fakeFetch();
  const client = new PulseClient({ fetch: fetchFn, apiKey: "key1" });
  await client.listWebsites();
  assert.equal(calls[0].init.headers[API_KEY_HEADER], "key1");
  assert.equal(calls[0].init.headers.authorization, "Bearer key1");
});

test("token wins the bearer header when both are given", async () => {
  const { calls, fetchFn } = fakeFetch();
  const client = new PulseClient({ fetch: fetchFn, token: "tok", apiKey: "key1" });
  await client.listWebsites();
  assert.equal(calls[0].init.headers.authorization, "Bearer tok");
  assert.equal(calls[0].init.headers[API_KEY_HEADER], "key1");
});

test("caller headers override credential headers", async () => {
  const { calls, fetchFn } = fakeFetch();
  const client = new PulseClient({
    fetch: fetchFn,
    token: "tok",
    headers: { authorization: "Bearer other", "x-team": "a" },
  });
  await client.listWebsites({}, { headers: { "x-team": "b" } });
  assert.equal(calls[0].init.headers.authorization, "Bearer other");
  assert.equal(calls[0].init.headers["x-team"], "b");
  assert.equal(calls[0].init.headers.accept, "application/json");
});

test("withToken replaces the credential and drops the api key", async () => {
  const { calls, fetchFn } = fakeFetch();
  const client = new PulseClient({
    fetch: fetchFn,
    apiKey: "key1",
    headers: { "x-team": "a" },
    timeout: 5000,
  });
  const next = client.withToken("fresh");
  assert.equal(next.timeout, 5000);
  await next.listWebsites();
  assert.equal(calls[0].init.headers.authorization, "Bearer fresh");
  assert.equal(calls[0].init.headers[API_KEY_HEADER], undefined);
  assert.equal(calls[0].init.headers["x-team"], "a");
});

test("flat input splits into path, query and body", async () => {
  const { calls, fetchFn } = fakeFetch();
  const client = new PulseClient({ fetch: fetchFn, baseUrl: "https://example.com/api" });
  await client.createWebsiteSegment({
    websiteId: "site 1",
    name: "Mobile",
    type: "segment",
    parameters: { match: "all" },
  });
  assert.equal(calls[0].url, "https://example.com/api/websites/site%201/segments");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers["content-type"], "application/json");
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    name: "Mobile",
    type: "segment",
    parameters: { match: "all" },
  });
});

test("declared and dynamic keys go to the query string without a body", async () => {
  const { calls, fetchFn } = fakeFetch();
  const client = new PulseClient({ fetch: fetchFn });
  await client.getWebsiteStats({
    websiteId: "w1",
    startAt: 1000,
    endAt: 2000,
    "path1": "/pricing",
    tag: ["a", "b"],
    when: new Date("2026-11-01T00:00:00Z"),
    empty: null,
    missing: undefined,
  });
  const url = new URL(calls[0].url);
  assert.equal(url.pathname, "/api/websites/w1/stats");
  assert.equal(url.searchParams.get("startAt"), "1000");
  assert.equal(url.searchParams.get("path1"), "/pricing");
  assert.deepEqual(url.searchParams.getAll("tag"), ["a", "b"]);
  assert.equal(url.searchParams.get("when"), "2026-11-01T00:00:00.000Z");
  assert.equal(url.searchParams.has("empty"), false);
  assert.equal(url.searchParams.has("missing"), false);
  assert.equal(calls[0].init.body, undefined);
});

test("missing path parameter throws before any request", async () => {
  const { calls, fetchFn } = fakeFetch();
  const client = new PulseClient({ fetch: fetchFn });
  await assert.rejects(() => client.getWebsite({}), /websiteId/);
  await assert.rejects(() => client.getWebsite({ websiteId: "" }), /websiteId/);
  assert.equal(calls.length, 0);
});

test("body operations send a body even when empty, including delete", async () => {
  const { calls, fetchFn } = fakeFetch();
  const client = new PulseClient({ fetch: fetchFn });
  await client.deletePulseWebsitesWebsiteIdReports({ websiteId: "w1" });
  assert.equal(calls[0].init.method, "DELETE");
  assert.equal(calls[0].init.body, "{}");
  assert.equal(calls[0].init.headers["content-type"], "application/json");
});

test("positional form with parameters", async () => {
  const { calls, fetchFn } = fakeFetch();
  const client = new PulseClient({ fetch: fetchFn });
  await client.getWebsiteStats("w1", { startAt: 1, endAt: 2 });
  assert.equal(calls[0].url, "http://localhost:3000/api/websites/w1/stats?startAt=1&endAt=2");
});

test("positional form without parameters, with request options", async () => {
  const { calls, fetchFn } = fakeFetch();
  const client = new PulseClient({ fetch: fetchFn });
  await client.getWebsite("w1", { headers: { "x-a": "1" } });
  assert.equal(calls[0].url, "http://localhost:3000/api/websites/w1");
  assert.equal(calls[0].init.headers["x-a"], "1");
});

test("positional form with two identifiers", async () => {
  const { calls, fetchFn } = fakeFetch();
  const client = new PulseClient({ fetch: fetchFn });
  await client.getWebsiteSession("w1", "s1");
  await client.getWebsiteSessionActivity("w1", "s1", { startAt: 5 });
  assert.equal(calls[0].url, "http://localhost:3000/api/websites/w1/sessions/s1");
  assert.equal(
    calls[1].url,
    "http://localhost:3000/api/websites/w1/sessions/s1/activity?startAt=5",
  );
});

test("call invokes any operation by id and getWebsites aliases listWebsites", async () => {
  const { calls, fetchFn } = fakeFetch();
  const client = new PulseClient({ fetch: fetchFn });
  await client.call("getMe");
  await client.getWebsites();
  assert.equal(calls[0].url, "http://localhost:3000/api/me");
  assert.equal(calls[1].url, "http://localhost:3000/api/websites");
});

test("empty response resolves to undefined and text stays text", async () => {
  const empty = fakeFetch({ body: "" });
  assert.equal(
    await new PulseClient({ fetch: empty.fetchFn }).listWebsites(),
    undefined,
  );
  const text = fakeFetch({ body: "plain", contentType: "text/plain" });
  assert.equal(
    await new PulseClient({ fetch: text.fetchFn }).listWebsites(),
    "plain",
  );
});

test("malformed JSON on success throws invalid-json", async () => {
  const { fetchFn } = fakeFetch({ body: "{nope" });
  const client = new PulseClient({ fetch: fetchFn });
  await assert.rejects(
    () => client.listWebsites(),
    (error) => isPulseApiError(error) && error.code === "invalid-json",
  );
});

test("error shape carries status, code, message, method, url and body", async () => {
  const { fetchFn } = fakeFetch({
    status: 404,
    body: JSON.stringify({ error: { code: "not-found", message: "No such site" } }),
  });
  const client = new PulseClient({ fetch: fetchFn });
  await assert.rejects(
    () => client.getWebsite({ websiteId: "w1" }),
    (error) => {
      assert.equal(error.name, "PulseApiError");
      assert.equal(error.status, 404);
      assert.equal(error.code, "not-found");
      assert.equal(error.message, "No such site");
      assert.equal(error.method, "GET");
      assert.match(error.url, /\/websites\/w1$/);
      assert.equal(error.isNotFound, true);
      assert.equal(error.isServerError, false);
      return true;
    },
  );
});

test("error code and message fall back to status defaults", async () => {
  const cases = [
    [400, "bad-request", "Bad request"],
    [401, "unauthorized", "Unauthorized"],
    [403, "forbidden", "Forbidden"],
    [413, "payload-too-large", "Request failed with status 413"],
    [429, "rate-limited", "Too many requests"],
    [503, "service-unavailable", "Server error"],
    [500, "server-error", "Server error"],
    [418, "request-failed", "Request failed with status 418"],
  ];
  for (const [status, code, message] of cases) {
    const error = new PulseApiError({ status, method: "GET", url: "https://x" });
    assert.equal(error.code, code, String(status));
    assert.equal(error.message, message, String(status));
  }
  const unauthorised = new PulseApiError({ status: 401, method: "GET", url: "u" });
  assert.equal(unauthorised.isUnauthorized, true);
  assert.equal(
    new PulseApiError({ status: 403, method: "GET", url: "u" }).isForbidden,
    true,
  );
  assert.equal(
    new PulseApiError({ status: 429, method: "GET", url: "u" }).isRateLimited,
    true,
  );
  assert.equal(
    new PulseApiError({ status: 502, method: "GET", url: "u" }).isServerError,
    true,
  );
});

test("isPulseApiError accepts foreign objects with the same name", () => {
  assert.equal(isPulseApiError({ name: "PulseApiError" }), true);
  assert.equal(isPulseApiError(new Error("x")), false);
  assert.equal(isPulseApiError(null), false);
});

test("network failures wrap in PulseApiError with the cause kept", async () => {
  const failure = new TypeError("fetch failed");
  const client = new PulseClient({
    fetch: async () => {
      throw failure;
    },
  });
  await assert.rejects(
    () => client.listWebsites(),
    (error) =>
      isPulseApiError(error) &&
      error.status === 0 &&
      error.code === "network-error" &&
      /fetch failed/.test(error.message) &&
      error.cause === failure,
  );
});

test("timeout aborts the request", async () => {
  const client = new PulseClient({
    timeout: 10,
    fetch: (url, init) =>
      new Promise((resolve, reject) => {
        init.signal.addEventListener("abort", () =>
          reject(new DOMException("Aborted", "AbortError")),
        );
      }),
  });
  await assert.rejects(
    () => client.listWebsites(),
    (error) => isPulseApiError(error) && error.code === "timeout" && error.status === 0,
  );
});

test("caller signal is forwarded when a timeout is set", async () => {
  const controller = new AbortController();
  const client = new PulseClient({
    timeout: 60000,
    fetch: (url, init) =>
      new Promise((resolve, reject) => {
        init.signal.addEventListener("abort", () =>
          reject(new DOMException("Aborted", "AbortError")),
        );
      }),
  });
  const pending = client.listWebsites({}, { signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, /Aborted/);
});

test("gaps operations cover the More tools routes", async () => {
  const gaps = Object.values(operations).filter((op) => op.path.includes("/gaps"));
  assert.equal(gaps.length, 90);
  assert.equal(
    gaps.filter((op) => op.path.startsWith("/api/pulse/websites/")).length,
    79,
  );
  assert.equal(
    gaps.filter((op) => op.path.startsWith("/api/public/gaps")).length,
    11,
  );
  const { calls, fetchFn } = fakeFetch();
  const client = new PulseClient({ fetch: fetchFn });
  await client.getPulseWebsitesWebsiteIdGapsGroupsHeavyUsers({
    websiteId: "w1",
    days: 7,
    limit: 5,
  });
  assert.equal(
    calls[0].url,
    "http://localhost:3000/api/pulse/websites/w1/gaps/groups/heavy-users?days=7&limit=5",
  );
  await client.postPulseWebsitesWebsiteIdGapsFlagsEvaluate({
    websiteId: "w1",
    subjectId: "user-1",
    keys: ["new-checkout"],
  });
  assert.equal(calls[1].init.method, "POST");
  assert.deepEqual(JSON.parse(calls[1].init.body), {
    subjectId: "user-1",
    keys: ["new-checkout"],
  });
  await client.deletePulseWebsitesWebsiteIdGapsNotificationsRuleIdPushSubscriptions({
    websiteId: "w1",
    ruleId: "r1",
    endpoint: "https://push.example/sub",
  });
  assert.equal(calls[2].init.method, "DELETE");
  assert.deepEqual(JSON.parse(calls[2].init.body), {
    endpoint: "https://push.example/sub",
  });
  await client.getPublicGapsFlagsConfig({ websiteId: "w1", subjectId: "anon" });
  assert.equal(
    calls[3].url,
    "http://localhost:3000/api/public/gaps/flags/config?websiteId=w1&subjectId=anon",
  );
  await client.getPublicGaps();
  assert.equal(calls[4].url, "http://localhost:3000/api/public/gaps");
});

test("invalid baseUrl is rejected at construction", () => {
  const { fetchFn } = fakeFetch();
  for (const baseUrl of ["not a url", "ftp://example.com/api", "https://example.com/api?x=1", "example.com/api"]) {
    assert.throws(() => new PulseClient({ fetch: fetchFn, baseUrl }), /baseUrl/, baseUrl);
  }
  assert.equal(
    new PulseClient({ fetch: fetchFn, baseUrl: " https://example.com/api/ " }).baseUrl,
    "https://example.com/api",
  );
});

test("server error detail survives every body shape", () => {
  const shapes = [
    [{ error: { message: "Key expired", code: "key-expired" } }, "Key expired", "key-expired"],
    [{ error: "Key expired" }, "Key expired", "unauthorized"],
    [{ message: "Key expired", code: "key-expired" }, "Key expired", "key-expired"],
    [{ detail: "Key expired" }, "Key expired", "unauthorized"],
    ["Key expired", "Key expired", "unauthorized"],
  ];
  for (const [body, message, code] of shapes) {
    const error = new PulseApiError({ status: 401, method: "GET", url: "u", body });
    assert.equal(error.message, message);
    assert.equal(error.code, code);
  }
});

test("version constants match the package version", async () => {
  const { readFileSync } = await import("node:fs");
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(API_VERSION, pkg.version);
});
