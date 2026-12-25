import assert from "node:assert/strict";
import { test } from "node:test";
import { PulseApiError } from "@pulselytics/api-client";
import {
  allTools,
  coreTools,
  createPulseMcpHttpHandler,
  createPulseMcpServer,
  describeError,
  McpToolError,
  reportTools,
  resolveClientOptions,
  SERVER_INSTRUCTIONS,
  SERVER_NAME,
  SERVER_VERSION,
} from "../dist/esm/index.js";

const SITE = "22b2f421-fb19-48e8-af79-2cea2c37825f";
const silent = { info() {}, error() {} };

function tool(name) {
  const found = allTools.find((entry) => entry.name === name);
  assert.ok(found, name);
  return found;
}

function context(client) {
  return { client, logger: silent };
}

test("catalogue holds core and report tools in order", () => {
  assert.equal(coreTools.length, 15);
  assert.equal(reportTools.length, 9);
  assert.equal(allTools.length, 24);
  assert.equal(allTools[0].name, "list_websites");
  assert.equal(allTools[14].name, "list_segments");
  assert.equal(allTools[15].name, "list_funnels");
  assert.equal(allTools[20].name, "get_engagement");
  assert.equal(allTools[23].name, "get_performance");
  for (const entry of allTools) {
    assert.ok(entry.title.length > 0, entry.name);
    assert.ok(entry.description.length > 20, entry.name);
  }
  assert.equal(SERVER_NAME, "pulse");
  assert.equal(SERVER_VERSION, "1.2.12");
  assert.match(SERVER_INSTRUCTIONS, /list_websites/);
  assert.match(SERVER_INSTRUCTIONS, /read-only/);
});

test("get_realtime is the one non-idempotent tool", () => {
  assert.equal(tool("get_realtime").annotations.idempotentHint, false);
  for (const entry of allTools) {
    if (entry.name !== "get_realtime") {
      assert.notEqual(entry.annotations?.idempotentHint, false, entry.name);
    }
  }
});

test("env resolution prefers PULSE_API_URL and trims values", () => {
  const options = resolveClientOptions({
    PULSE_API_URL: " https://example.com/api/ ",
    PULSE_URL: "https://other.example.com",
    PULSE_API_TOKEN: " tok ",
  });
  assert.deepEqual(options, { baseUrl: "https://example.com/api", token: "tok" });
});

test("env resolution appends /api to PULSE_URL once", () => {
  assert.equal(
    resolveClientOptions({ PULSE_URL: "https://example.com/", PULSE_API_KEY: "k" }).baseUrl,
    "https://example.com/api",
  );
  assert.equal(
    resolveClientOptions({ PULSE_URL: "https://example.com/api", PULSE_API_KEY: "k" }).baseUrl,
    "https://example.com/api",
  );
});

test("env resolution keeps token and key, and allows no URL", () => {
  assert.deepEqual(
    resolveClientOptions({ PULSE_API_TOKEN: "t", PULSE_API_KEY: "k" }),
    { token: "t", apiKey: "k" },
  );
});

test("env resolution throws naming both credential variables", () => {
  assert.throws(() => resolveClientOptions({}), /PULSE_API_TOKEN.*PULSE_API_KEY/);
  assert.throws(
    () => resolveClientOptions({ PULSE_URL: "https://example.com" }),
    /PULSE_API_TOKEN/,
  );
});

test("describeError passes McpToolError through", () => {
  const described = describeError(new McpToolError("invalid_date", "Bad date"));
  assert.deepEqual(described, { code: "invalid_date", message: "Bad date" });
});

test("describeError maps 400 with sanitised details", () => {
  const error = new PulseApiError({
    status: 400,
    method: "GET",
    url: "https://x",
    body: { error: { code: "bad-request", message: "Unknown metric type", status: 400, field: "type" } },
  });
  const described = describeError(error);
  assert.equal(described.code, "invalid_input");
  assert.equal(described.message, "Unknown metric type");
  assert.equal(described.status, 400);
  assert.deepEqual(described.details, { field: "type" });
});

test("describeError maps 401 by whether a site was named", () => {
  const error = new PulseApiError({ status: 401, method: "GET", url: "https://x" });
  assert.equal(describeError(error).code, "auth_expired");
  assert.equal(describeError(error, { websiteId: SITE }).code, "access_denied");
  assert.equal(describeError(error, { sessionId: "s" }).code, "access_denied");
});

test("describeError maps 403, 404, 429 and server errors", () => {
  const make = (status) => new PulseApiError({ status, method: "GET", url: "https://x" });
  assert.equal(describeError(make(403)).code, "access_denied");
  assert.match(describeError(make(404), { websiteId: SITE }).message, /website/);
  assert.match(describeError(make(404), { sessionId: "s" }).message, /session/);
  assert.match(describeError(make(404), { resource: "funnel" }).message, /funnel/);
  assert.equal(describeError(make(429)).code, "rate_limited");
  const server = describeError(make(500));
  assert.equal(server.code, "api_error");
  assert.equal(server.status, 500);
});

test("describeError maps network failures and unknowns", () => {
  assert.equal(describeError(new TypeError("fetch failed")).code, "network_error");
  assert.equal(
    describeError(new DOMException("Aborted", "AbortError")).code,
    "network_error",
  );
  assert.equal(describeError(new Error("boom")).code, "unknown");
  assert.equal(describeError("nope").code, "unknown");
});

test("list_websites forces includeTeams and shapes rows", async () => {
  let seen;
  const client = {
    async listWebsites(input) {
      seen = input;
      return [
        { id: SITE, name: "Store", domain: "shop.example.com", teamId: null, createdAt: "2026-11-01T00:00:00Z", extra: 1 },
      ];
    },
  };
  const result = await tool("list_websites").handler({}, context(client));
  assert.equal(seen.includeTeams, true);
  assert.deepEqual(result.websites, [
    { id: SITE, name: "Store", domain: "shop.example.com", teamId: null, createdAt: "2026-11-01T00:00:00.000Z" },
  ]);
  assert.equal(result.page, 1);
  assert.equal(result.pageSize, 20);
  assert.equal(result.hasMore, false);
});

test("paging clamps pageSize at 100", async () => {
  let seen;
  const client = {
    async listWebsites(input) {
      seen = input;
      return { data: [], count: 0 };
    },
  };
  // The schema caps pageSize too; the handler clamp is the second guard.
  await tool("list_websites").handler({ pageSize: 500 }, context(client));
  assert.equal(seen.pageSize, 100);
});

test("website stats derives rates from value and prev pairs", async () => {
  const client = {
    async getWebsiteStats() {
      return {
        pageviews: { value: 200, prev: 100 },
        visitors: { value: 80, prev: 40 },
        visits: { value: 100, prev: 50 },
        bounces: { value: 130, prev: 25 },
        totaltime: { value: 5000, prev: 2000 },
      };
    },
  };
  const result = await tool("get_website_stats").handler(
    { websiteId: SITE, startAt: "2026-11-01", endAt: "2026-12-01" },
    context(client),
  );
  assert.equal(result.compare, "prev");
  assert.equal(result.current.bounces, 100);
  assert.equal(result.current.bounceRate, 100);
  assert.equal(result.current.averageVisitDurationSeconds, 50);
  assert.equal(result.current.viewsPerVisit, 2);
  assert.equal(result.previous.pageviews, 100);
  assert.equal(result.previous.bounceRate, 50);
});

test("bad dates fail with invalid_date and invalid_date_range", async () => {
  const client = { async getWebsiteStats() { return {}; } };
  await assert.rejects(
    () => tool("get_website_stats").handler({ websiteId: SITE, startAt: "not-a-date" }, context(client)),
    (error) => error.code === "invalid_date",
  );
  await assert.rejects(
    () =>
      tool("get_website_stats").handler(
        { websiteId: SITE, startAt: "2026-12-01", endAt: "2026-11-01" },
        context(client),
      ),
    (error) => error.code === "invalid_date_range",
  );
});

test("metrics measure follows the dimension and rows are shaped", async () => {
  const client = {
    async getWebsiteMetrics() {
      return [{ x: null, y: 3 }, { x: "Chrome", y: 9 }];
    },
  };
  const result = await tool("get_website_metrics").handler(
    { websiteId: SITE, startAt: "2026-11-01", type: "browser" },
    context(client),
  );
  assert.equal(result.measure, "visitors");
  assert.deepEqual(result.metrics, [
    { name: "(none)", value: 3 },
    { name: "Chrome", value: 9 },
  ]);
});

test("metrics rejects an event filter with a non-event type", async () => {
  const client = { async getWebsiteMetrics() { return []; } };
  await assert.rejects(
    () =>
      tool("get_website_metrics").handler(
        { websiteId: SITE, startAt: "2026-11-01", type: "path", filters: { event: "purchase" } },
        context(client),
      ),
    (error) => error.code === "invalid_input",
  );
});

test("filters schema rejects unknown keys and pageview filters reject event", () => {
  const stats = tool("get_website_stats").inputSchema;
  assert.equal(
    stats.safeParse({ websiteId: SITE, startAt: "2026-11-01", filters: { nope: "x" } }).success,
    false,
  );
  assert.equal(
    stats.safeParse({ websiteId: SITE, startAt: "2026-11-01", filters: { event: "x" } }).success,
    false,
  );
  const events = tool("get_events").inputSchema;
  assert.equal(
    events.safeParse({ websiteId: SITE, startAt: "2026-11-01", filters: { event: "purchase" } }).success,
    true,
  );
});

test("empty filter values are dropped before forwarding", async () => {
  let seen;
  const client = {
    async getWebsiteStats(input) {
      seen = input;
      return {};
    },
  };
  await tool("get_website_stats").handler(
    { websiteId: SITE, startAt: "2026-11-01", filters: { country: "IN", browser: "  " } },
    context(client),
  );
  assert.equal(seen.country, "IN");
  assert.equal("browser" in seen, false);
});

test("run_funnel schema demands exactly one of funnelId and steps", () => {
  const schema = tool("run_funnel").inputSchema;
  const base = { websiteId: SITE, startAt: "2026-11-01" };
  assert.equal(schema.safeParse(base).success, false);
  assert.equal(
    schema.safeParse({
      ...base,
      funnelId: SITE,
      steps: [{ type: "path", value: "/" }, { type: "event", value: "purchase" }],
    }).success,
    false,
  );
  assert.equal(
    schema.safeParse({
      ...base,
      steps: [{ type: "path", value: "/" }, { type: "event", value: "purchase" }],
    }).success,
    true,
  );
});

test("run_funnel sends ad-hoc steps as JSON with the window", async () => {
  let seen;
  const client = {
    async getWebsiteFunnelStats(input) {
      seen = input;
      return {
        steps: [
          { type: "path", value: "/", visitors: 100 },
          { type: "event", value: "purchase", visitors: 25 },
        ],
      };
    },
  };
  const result = await tool("run_funnel").handler(
    {
      websiteId: SITE,
      startAt: "2026-11-01",
      steps: [{ type: "path", value: "/" }, { type: "event", value: "purchase" }],
    },
    context(client),
  );
  assert.equal(JSON.parse(seen.steps).length, 2);
  assert.equal(seen.window, 60);
  assert.equal(result.windowMinutes, 60);
  assert.equal(result.steps[1].dropped, 75);
  assert.equal(result.steps[1].dropoffRate, 75);
  assert.equal(result.steps[1].remainingRate, 25);
});

test("get_session caps activity at 200 and flags truncation", async () => {
  const activity = Array.from({ length: 250 }, (_, index) => ({
    id: `e${index}`,
    createdAt: "2026-11-01T00:00:00Z",
    eventType: 1,
    urlPath: "/",
    visitId: "v1",
  }));
  const client = {
    async getWebsiteSession() {
      return { id: "s1", firstSeen: "2026-11-01T00:00:00Z", lastSeen: "2026-11-01T01:00:00Z", visits: 1, views: 2, events: 0 };
    },
    async getWebsiteSessionProperties() {
      return [{ key: "plan", value: "team" }];
    },
    async getWebsiteSessionActivity() {
      return { data: activity };
    },
  };
  const result = await tool("get_session").handler(
    { websiteId: SITE, sessionId: SITE },
    context(client),
  );
  assert.equal(result.activity.length, 200);
  assert.equal(result.activityTruncated, true);
  assert.deepEqual(result.properties, { plan: "team" });
  assert.equal(result.session.firstAt, "2026-11-01T00:00:00.000Z");
});

test("server factory builds with the default tool set", () => {
  const server = createPulseMcpServer({ client: {} });
  assert.ok(server);
});

test("http handler refuses requests without verified authInfo", async () => {
  const handler = createPulseMcpHttpHandler({
    createClient: async () => ({}),
  });
  await assert.rejects(
    () =>
      handler.fetch(
        new Request("http://localhost/mcp", { method: "POST", body: "{}" }),
      ),
    /verify/,
  );
});

test("server version matches the package version", async () => {
  const { readFileSync } = await import("node:fs");
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(SERVER_VERSION, pkg.version);
});
