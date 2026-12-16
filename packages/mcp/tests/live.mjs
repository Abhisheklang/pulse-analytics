// Live checks for both packages against a running seeded Pulse.
// Usage: PULSE_BASE=http://127.0.0.1:3100 node tests/live.mjs
// Signs in as demo, creates an API key through the client, then exercises
// the client, every MCP tool handler, the HTTP handler and the stdio bin.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { PulseClient, isPulseApiError } from "@pulselytics/api-client";
import {
  allTools,
  createPulseMcpHttpHandler,
  silentLogger,
} from "../dist/esm/index.js";

const base = process.env.PULSE_BASE || "http://127.0.0.1:3100";
let passed = 0;
function check(name, condition, detail = "") {
  assert.ok(condition, `${name} ${detail}`);
  passed += 1;
  console.log(`ok - ${name}`);
}

// Sign in and mint an API key through the client itself.
const anonymous = new PulseClient({ baseUrl: `${base}/api` });
const login = await anonymous.login({
  username: "demo",
  password: "demo-password",
});
check("login returns a token", typeof login.token === "string");

const session = anonymous.withToken(login.token);
const me = await session.getMe();
check("getMe answers for the session token", Boolean(me.username || me.id));

const created = await session.createMyApiKey({ name: "wave8-live-test" });
check("createMyApiKey returns the plain key once", typeof created.key === "string");

const client = new PulseClient({ baseUrl: `${base}/api`, apiKey: created.key });
const websites = await client.listWebsites({ includeTeams: true });
check("api key lists websites", Array.isArray(websites) && websites.length > 0);
const site = websites[0];

const now = Date.now();
const startAt = now - 90 * 24 * 60 * 60 * 1000;
const stats = await client.getWebsiteStats({ websiteId: site.id, startAt, endAt: now });
check("stats answer with totals", stats.pageviews.value > 0);
const positional = await client.getWebsiteStats(site.id, { startAt, endAt: now });
check("positional stats match", positional.pageviews.value === stats.pageviews.value);
const viaCall = await client.call("getWebsiteActive", { websiteId: site.id });
check("call escape hatch answers", typeof viaCall.visitors === "number");

try {
  await anonymous.listWebsites();
  check("unauthenticated call throws", false);
} catch (error) {
  check(
    "unauthenticated call throws a PulseApiError 401",
    isPulseApiError(error) && error.status === 401 && error.isUnauthorized,
  );
}
try {
  await client.getWebsite({ websiteId: "00000000-0000-0000-0000-000000000000" });
  check("unknown website throws", false);
} catch (error) {
  check(
    "unknown website throws 403 or 404",
    isPulseApiError(error) && [403, 404].includes(error.status),
    `status ${error.status}`,
  );
}

// Every MCP tool handler against the live app.
const context = { client, logger: silentLogger };
const start = new Date(startAt).toISOString();
const sessions = await allTools
  .find((entry) => entry.name === "get_sessions")
  .handler({ websiteId: site.id, startAt: start, pageSize: 1 }, context);
const sessionId = sessions.sessions[0]?.id;
const funnels = await allTools
  .find((entry) => entry.name === "list_funnels")
  .handler({ websiteId: site.id }, context);

const inputs = {
  list_websites: {},
  get_website_daterange: { websiteId: site.id },
  get_website_stats: { websiteId: site.id, startAt: start },
  get_website_traffic: { websiteId: site.id, startAt: start, unit: "day" },
  get_website_metrics: { websiteId: site.id, startAt: start, type: "path", limit: 5 },
  get_realtime: { websiteId: site.id },
  get_events: { websiteId: site.id, startAt: start, pageSize: 5 },
  get_event_stats: { websiteId: site.id, startAt: start },
  get_event_series: { websiteId: site.id, startAt: start, limit: 5 },
  get_event_properties: { websiteId: site.id, startAt: start },
  get_sessions: { websiteId: site.id, startAt: start, pageSize: 5 },
  get_session_stats: { websiteId: site.id, startAt: start },
  get_session: { websiteId: site.id, sessionId },
  get_annotations: { websiteId: site.id },
  list_segments: { websiteId: site.id },
  list_funnels: { websiteId: site.id },
  run_funnel: { websiteId: site.id, startAt: start, funnelId: funnels.funnels[0].id },
  get_goals: { websiteId: site.id, startAt: start },
  run_journey: { websiteId: site.id, startAt: start, steps: 3 },
  run_retention: { websiteId: site.id, startAt: start },
  get_engagement: { websiteId: site.id, days: 30 },
  run_attribution: {
    websiteId: site.id,
    startAt: start,
    conversionType: "event",
    conversion: "purchase",
  },
  get_revenue: { websiteId: site.id, startAt: start, currency: "usd" },
  get_performance: {
    websiteId: site.id,
    startAt: start,
    metric: "lcp",
    breakdown: "path",
    limit: 5,
  },
};

for (const entry of allTools) {
  const input = entry.inputSchema.parse(inputs[entry.name]);
  const result = await entry.handler(input, context);
  check(`tool ${entry.name} answers`, result && typeof result === "object");
  if (entry.name === "get_website_stats") {
    check("tool stats carry totals", result.current.pageviews > 0);
  }
  if (entry.name === "get_website_daterange") {
    check("tool daterange reports data", result.hasData === true);
  }
  if (entry.name === "run_funnel") {
    check("tool funnel has steps", result.steps.length > 1);
  }
  if (entry.name === "get_performance") {
    check("tool performance has vitals", result.vitals.lcp.p75 > 0);
  }
}

// Event property values mode, with a property the seed records.
const propertyValues = await allTools
  .find((entry) => entry.name === "get_event_properties")
  .handler({ websiteId: site.id, startAt: start, propertyName: "product" }, context);
check("event property values answer", propertyValues.values.length > 0);

// HTTP handler: legacy stateless JSON-RPC with verified authInfo.
const handler = createPulseMcpHttpHandler({
  createClient: async (authInfo) =>
    new PulseClient({ baseUrl: `${base}/api`, apiKey: authInfo.token }),
  logger: silentLogger,
});
const authInfo = { token: created.key, clientId: "live-test", scopes: [] };
async function rpc(body) {
  const response = await handler.fetch(
    new Request("http://localhost/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify(body),
    }),
    { authInfo },
  );
  const text = await response.text();
  const line = text.split("\n").find((entry) => entry.startsWith("data:"));
  return JSON.parse(line ? line.slice(5) : text);
}
const initialised = await rpc({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "live-test", version: "0.0.0" },
  },
});
check(
  "http initialize names the server",
  initialised.result?.serverInfo?.name === "pulse",
  JSON.stringify(initialised).slice(0, 200),
);
const listed = await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
check("http tools/list returns every tool", listed.result?.tools?.length === 24);
const called = await rpc({
  jsonrpc: "2.0",
  id: 3,
  method: "tools/call",
  params: { name: "list_websites", arguments: {} },
});
check(
  "http tools/call returns structured content",
  Array.isArray(called.result?.structuredContent?.websites),
  JSON.stringify(called).slice(0, 200),
);
const failed = await rpc({
  jsonrpc: "2.0",
  id: 4,
  method: "tools/call",
  params: {
    name: "get_website_stats",
    arguments: { websiteId: site.id, startAt: "not-a-date" },
  },
});
check(
  "http tool failure is flagged, not thrown",
  failed.result?.isError === true &&
    failed.result?.structuredContent?.error?.code === "invalid_date",
  JSON.stringify(failed).slice(0, 200),
);

// Stdio bin: initialize, list tools, call one, then close stdin.
const bin = spawn(process.execPath, ["dist/esm/bin.js"], {
  cwd: new URL("..", import.meta.url).pathname,
  env: {
    ...process.env,
    PULSE_API_URL: `${base}/api`,
    PULSE_API_KEY: created.key,
  },
  stdio: ["pipe", "pipe", "pipe"],
});
let stdout = "";
let stderr = "";
bin.stdout.on("data", (chunk) => (stdout += chunk));
bin.stderr.on("data", (chunk) => (stderr += chunk));
const send = (message) => bin.stdin.write(`${JSON.stringify(message)}\n`);
send({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "live-test", version: "0.0.0" },
  },
});
send({ jsonrpc: "2.0", method: "notifications/initialized" });
send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
send({
  jsonrpc: "2.0",
  id: 3,
  method: "tools/call",
  params: { name: "get_realtime", arguments: { websiteId: site.id } },
});
await new Promise((resolve) => setTimeout(resolve, 4000));
bin.stdin.end();
await new Promise((resolve) => bin.on("exit", resolve));
const messages = stdout
  .split("\n")
  .filter(Boolean)
  .map((line) => JSON.parse(line));
check(
  "stdio bin initialises as pulse",
  messages.some((message) => message.result?.serverInfo?.name === "pulse"),
  stdout.slice(0, 200),
);
check(
  "stdio bin lists every tool",
  messages.some((message) => message.result?.tools?.length === 24),
);
check(
  "stdio bin answers a tool call",
  messages.some(
    (message) =>
      typeof message.result?.structuredContent?.activeVisitors === "number",
  ),
);
check("stdio logs stay off stdout", !stdout.includes("tool_call"));
check("stdio logs tool calls to stderr", stderr.includes("tool_call"), stderr.slice(0, 200));

// Bin without credentials exits 1 with the reason on stderr.
const bare = spawn(process.execPath, ["dist/esm/bin.js"], {
  cwd: new URL("..", import.meta.url).pathname,
  env: { ...process.env, PULSE_API_URL: "", PULSE_URL: "", PULSE_API_TOKEN: "", PULSE_API_KEY: "" },
  stdio: ["ignore", "pipe", "pipe"],
});
let bareStderr = "";
bare.stderr.on("data", (chunk) => (bareStderr += chunk));
const bareCode = await new Promise((resolve) => bare.on("exit", resolve));
check("bin without credentials exits 1", bareCode === 1);
check("bin names the credential variables", /PULSE_API_TOKEN/.test(bareStderr));

// Clean up the key the test created.
await session.deleteMyApiKey({ keyId: created.id });
check("test api key revoked", true);

console.log(`\n${passed} live checks passed against ${base}`);
