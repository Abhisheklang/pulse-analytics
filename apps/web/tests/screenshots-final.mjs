// Final parity screenshots from the running app: every screen, desktop
// and phone, full page, scrolled through, tabs clicked, with console,
// network and server log errors recorded per screen.
// Usage: node tests/screenshots-final.mjs [output-dir]
import { spawn } from "child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "fs";
import os from "os";
import path from "path";

const base = process.env.PULSE_BASE || "http://127.0.0.1:3000";
const outDir = process.argv[2] || path.resolve("docs/screenshots/final");
const serverLog = process.env.PULSE_SERVER_LOG || "/tmp/pulse-server.log";
const chromeBin = process.env.CHROME_BIN
  || path.join(os.homedir(), ".cache/ms-playwright/chromium-1248/chrome-linux64/chrome");
mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function api(pathname, options = {}) {
  const res = await fetch(base + pathname, {
    method: options.method || "GET",
    headers: { "content-type": "application/json", ...(options.headers || {}) },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
async function login(username, password) {
  const result = await api("/api/auth/login", { method: "POST", body: { username, password } });
  return result.data.token;
}
const demoToken = await login("demo", "demo-password");
let adminToken = await login("admin", process.env.ADMIN_PASSWORD || "suite-admin-password");
if (!adminToken) {
  adminToken = await login("admin", "change-me-now");
  await api("/api/me/password", {
    method: "POST", headers: { authorization: `Bearer ${adminToken}` },
    body: { currentPassword: "change-me-now", newPassword: "suite-admin-password" },
  });
  adminToken = await login("admin", "suite-admin-password");
}
const auth = { authorization: `Bearer ${demoToken}` };
const sites = (await api("/api/websites", { headers: auth })).data;
const store = sites.find((site) => site.name === "Northwind Store") || sites[0];
const team = (await api("/api/teams", { headers: auth })).data[0];
const board = (await api("/api/boards", { headers: auth })).data[0];
const link = (await api("/api/links", { headers: auth })).data[0];
const pixel = (await api("/api/pixels", { headers: auth })).data[0];
const now = Date.now();
const range = `startAt=${now - 90 * 864e5}&endAt=${now}`;
const sessions = (await api(`/api/websites/${store.id}/sessions?${range}`, { headers: auth })).data;
const sessionId = sessions.data[0].id || sessions.data[0].sessionId;
const replays = (await api(`/api/websites/${store.id}/replays?${range}`, { headers: auth })).data;
const visitId = replays.data[0].visitId;
const errors = (await api(`/api/websites/${store.id}/errors?${range}`, { headers: auth })).data;
const issueId = (errors.data || errors.issues || [])[0]?.id;
const shares = (await api(`/api/websites/${store.id}/shares`, { headers: auth })).data;
const shareSlug = shares[0]?.slug;
const webhooks = (await api(`/api/pulse/websites/${store.id}/webhooks`, { headers: auth })).data;
const adminUsers = (await api("/api/admin/users", {
  headers: { authorization: `Bearer ${adminToken}` },
})).data.data;
const maya = adminUsers.find((user) => user.username === "maya");
const mayaLogin = await api("/api/auth/login", {
  method: "POST", body: { username: "maya", password: "maya-password" },
});
const partialToken = mayaLogin.data.partialToken;

const W = `/websites/${store.id}`;
const screens = [
  ["home", "/"], ["websites", "/websites"], ["dashboard", "/dashboard"],
  ["dashboard-edit", "/dashboard/edit"], ["boards", "/boards"],
  ["board-view", `/boards/${board.id}`], ["board-design", `/boards/${board.id}/design`],
  ["board-edit", `/boards/${board.id}/edit`], ["board-create", "/boards/create"],
  ["links", "/links"], ["link-detail", `/links/${link.id}`],
  ["link-edit", `/links/${link.id}/edit`], ["pixels", "/pixels"],
  ["pixel-detail", `/pixels/${pixel.id}`], ["pixel-edit", `/pixels/${pixel.id}/edit`],
  ["teams", "/teams"], ["team-detail", `/teams/${team.id}`],
  ["rollup", "/rollup"], ["dashboards", "/dashboards"],
  ["getting-started", "/getting-started"], ["operations", "/operations", "admin"],
  ["console", `/console/${store.id}`],
  ["overview", W], ["events", `${W}/events`], ["sessions", `${W}/sessions`],
  ["session-profile", `${W}/sessions/${sessionId}`],
  ["realtime", `${W}/realtime`], ["compare", `${W}/compare`],
  ["breakdown", `${W}/breakdown`], ["searches", `${W}/searches`],
  ["goals", `${W}/goals`], ["funnels", `${W}/funnels`],
  ["journeys", `${W}/journeys`], ["retention", `${W}/retention`],
  ["heatmaps", `${W}/heatmaps`], ["replays", `${W}/replays`],
  ["replay-player", `${W}/replays/${visitId}`],
  ["segments", `${W}/segments`], ["cohorts", `${W}/cohorts`],
  ["ads", `${W}/ads`], ["utm", `${W}/utm`], ["experiments", `${W}/experiments`],
  ["revenue-tracking", `${W}/revenue-tracking`], ["revenue", `${W}/revenue`],
  ["attribution", `${W}/attribution`], ["uptime", `${W}/uptime`],
  ["vitals", `${W}/vitals`], ["performance", `${W}/performance`],
  ["errors", `${W}/errors`],
  ...(issueId ? [["error-detail", `${W}/errors/${issueId}`]] : []),
  ["quality", `${W}/quality`], ["insights", `${W}/insights`],
  ["ask", `${W}/ask`], ["alerts", `${W}/alerts`], ["reports", `${W}/reports`],
  ["debugger", `${W}/debugger`], ["privacy", `${W}/privacy`],
  ["import", `${W}/import`], ["badge-webhooks", `${W}/badge-webhooks`],
  ["exports", `${W}/exports`], ["website-settings", `${W}/settings`],
  ["settings", "/settings"], ["settings-preferences", "/settings/preferences"],
  ["settings-profile", "/settings/profile"], ["settings-security", "/settings/security"],
  ["settings-api-keys", "/settings/api-keys"], ["settings-teams", "/settings/teams"],
  ["settings-team-detail", `/settings/teams/${team.id}`],
  ["settings-websites", "/settings/websites"],
  ["settings-website-detail", `/settings/websites/${store.id}`],
  ["admin", "/admin", "admin"], ["admin-users", "/admin/users", "admin"],
  ["admin-user-detail", `/admin/users/${maya.id}`, "admin"],
  ["admin-websites", "/admin/websites", "admin"],
  ["admin-website-detail", `/admin/websites/${store.id}`, "admin"],
  ["admin-teams", "/admin/teams", "admin"],
  ["admin-team-detail", `/admin/teams/${team.id}`, "admin"],
  ["admin-security", "/admin/security", "admin"],
  ["admin-audit", "/admin/audit", "admin"],
  ["admin-scheduler", "/admin/scheduler", "admin"],
  ["admin-settings", "/admin/settings", "admin"],
  ["share-overview", `/share/${shareSlug}`, "none"],
  ["share-events", `/share/${shareSlug}/events`, "none"],
  ["status", `/status/${store.id}?token=${webhooks.badge?.token || ""}`, "none"],
  ["login", "/login", "none"], ["sso", "/sso", "none"],
  ["not-found", "/no-such-screen", "none"],
];

const chrome = spawn(chromeBin, [
  "--headless=new", "--disable-gpu", "--no-sandbox",
  "--remote-debugging-port=9335", "--user-data-dir=/tmp/pulse-chrome-final",
  "about:blank",
], { stdio: "ignore" });
let ws;
for (let attempt = 0; attempt < 40 && !ws; attempt++) {
  try {
    const targets = await (await fetch("http://127.0.0.1:9335/json")).json();
    const page = targets.find((target) => target.type === "page");
    if (page) ws = new WebSocket(page.webSocketDebuggerUrl);
  } catch { /* chrome still starting */ }
  if (!ws) await sleep(250);
}
await new Promise((resolve) => ws.addEventListener("open", resolve, { once: true }));
let nextId = 1;
const pending = new Map();
let consoleErrors = [];
let networkFailures = [];
const requestUrls = new Map();
ws.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message);
    pending.delete(message.id);
  } else if (message.method === "Runtime.consoleAPICalled"
    && ["error", "warning"].includes(message.params.type)) {
    consoleErrors.push(message.params.args.map((a) => a.value || a.description || "").join(" "));
  } else if (message.method === "Runtime.exceptionThrown") {
    consoleErrors.push(message.params.exceptionDetails?.exception?.description || "exception");
  } else if (message.method === "Log.entryAdded" && message.params.entry.level === "error") {
    consoleErrors.push(message.params.entry.text);
  } else if (message.method === "Network.requestWillBeSent") {
    requestUrls.set(message.params.requestId, message.params.request.url);
  } else if (message.method === "Network.loadingFailed") {
    const url = requestUrls.get(message.params.requestId) || "";
    // Aborted route prefetches are expected when the capture moves on;
    // any other failed request is a real problem.
    if (!(message.params.errorText === "net::ERR_ABORTED" && url.includes("_rsc="))) {
      networkFailures.push(`${message.params.errorText} ${url}`);
    }
  } else if (message.method === "Network.responseReceived"
    && message.params.response.status >= 400) {
    networkFailures.push(`${message.params.response.status} ${message.params.response.url}`);
  }
});
function send(method, params = {}) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve) => pending.set(id, resolve));
}
await send("Page.enable");
await send("Runtime.enable");
await send("Log.enable");
await send("Network.enable");

async function evaluate(expression) {
  const result = await send("Runtime.evaluate", {
    expression, awaitPromise: true, returnByValue: true,
  });
  return result.result?.result?.value;
}
async function setSession(kind) {
  await send("Network.clearBrowserCookies");
  const token = kind === "admin" ? adminToken : kind === "none" ? null : demoToken;
  if (token) {
    await send("Network.setCookie", {
      name: "pulse_token", value: token, url: base, path: "/",
    });
  }
}
function logSize() {
  try { return existsSync(serverLog) ? statSync(serverLog).size : 0; } catch { return 0; }
}
function logSince(offset) {
  try {
    const text = readFileSync(serverLog, "utf8").slice(offset);
    return text.split("\n").filter((line) =>
      /error|failed|exception/i.test(line) && !/Ready|Starting/.test(line));
  } catch { return []; }
}

const report = [];
async function capture(name, url, kind, width, height, interact) {
  consoleErrors = [];
  networkFailures = [];
  const logOffset = logSize();
  await setSession(kind);
  await send("Emulation.setDeviceMetricsOverride", {
    width, height, deviceScaleFactor: 1, mobile: width < 600,
  });
  await send("Page.navigate", { url: base + url });
  await sleep(1700);
  if (interact) { await evaluate(interact); await sleep(1300); }
  // Click every tab and open every disclosure, then scroll the full page.
  const tabCount = await evaluate(
    "document.querySelectorAll('[role=tab]').length") || 0;
  for (let i = 0; i < Math.min(tabCount, 12); i++) {
    await evaluate(`document.querySelectorAll('[role=tab]')[${i}]?.click()`);
    await sleep(350);
  }
  await evaluate(`(async () => {
    document.querySelectorAll('details:not([open]) summary')
      .forEach((s) => s.click());
    const step = Math.max(300, window.innerHeight * 0.8);
    for (let y = 0; y < document.body.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 90));
    }
    window.scrollTo(0, 0);
  })()`);
  await sleep(500);
  const metrics = await send("Page.getLayoutMetrics");
  const content = metrics.result.cssContentSize;
  const shot = await send("Page.captureScreenshot", {
    format: "png", captureBeyondViewport: true,
    clip: { x: 0, y: 0, width, height: Math.min(Math.ceil(content.height), 9000), scale: 1 },
  });
  const file = path.join(outDir, `${name}.png`);
  writeFileSync(file, Buffer.from(shot.result.data, "base64"));
  const overflow = await evaluate(
    "document.documentElement.scrollWidth - window.innerWidth");
  const heading = await evaluate(
    "document.querySelector('h1')?.textContent?.trim() || document.title");
  // The not-found screen is expected to answer 404; that is the screen
  // working, not a problem.
  const expected404 = name.startsWith("not-found");
  const entry = {
    name, url, width, height: Math.ceil(content.height), overflow, heading,
    tabsClicked: Math.min(tabCount, 12),
    consoleErrors: [...new Set(consoleErrors)].filter(
      (e) => !(expected404 && e.includes("404"))),
    networkFailures: [...new Set(networkFailures)].filter(
      (e) => !(expected404 && e.startsWith("404"))),
    serverErrors: logSince(logOffset),
  };
  report.push(entry);
  const problems = entry.consoleErrors.length + entry.networkFailures.length
    + entry.serverErrors.length;
  console.log(`${name}: ${width}x${entry.height} overflow=${overflow}`
    + (problems ? ` PROBLEMS ${JSON.stringify(entry.consoleErrors)}`
      + ` ${JSON.stringify(entry.networkFailures)} ${JSON.stringify(entry.serverErrors)}` : ""));
  return entry;
}

for (const [name, url, kind] of screens) {
  await capture(`${name}-desktop`, url, kind, 1440, 900);
  await capture(`${name}-phone`, url, kind, 390, 844);
}
// Intercepting modal routes: open from the list, over the list.
const sessionModal = "document.querySelector('tbody tr')?.click()";
await capture("session-modal-desktop", `${W}/sessions`, "demo", 1440, 900, sessionModal);
await capture("session-modal-phone", `${W}/sessions`, "demo", 390, 844, sessionModal);
const replayModal = `[...document.querySelectorAll('a')]
  .find((a) => a.href.includes('/replays/${visitId}'))?.click()`;
await capture("replay-modal-desktop", `${W}/replays`, "demo", 1440, 900, replayModal);
await capture("replay-modal-phone", `${W}/replays`, "demo", 390, 844, replayModal);
// Two-factor and logout last, since logout clears the session.
const twoFactor = `sessionStorage.setItem('pulse_partial_token', ${JSON.stringify(partialToken)});`
  + " location.href = '/login/two-factor'";
await capture("login-two-factor-desktop", "/login", "none", 1440, 900, twoFactor);
await capture("login-two-factor-phone", "/login", "none", 390, 844, twoFactor);
await capture("logout-desktop", "/logout", "demo", 1440, 900);
await capture("logout-phone", "/logout", "demo", 390, 844);

writeFileSync(path.join(outDir, "capture-report.json"),
  JSON.stringify({ screens: screens.length + 4, captures: report }, null, 2));
const bad = report.filter((entry) => entry.consoleErrors.length
  || entry.networkFailures.length || entry.serverErrors.length || entry.overflow > 1);
console.log(`\n${report.length} captures, ${bad.length} with problems`);
for (const entry of bad) console.log("PROBLEM", entry.name, entry.overflow,
  entry.consoleErrors, entry.networkFailures, entry.serverErrors);
chrome.kill();
process.exit(bad.length ? 1 : 0);
