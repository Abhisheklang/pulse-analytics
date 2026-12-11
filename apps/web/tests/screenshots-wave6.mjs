// Wave 6 screenshots from the running app, desktop and phone, full page.
// Also reports console errors and horizontal overflow per screen.
// Usage: node tests/screenshots-wave6.mjs [output-dir]
// Needs Chrome or Chromium: CHROME_BIN, or the Playwright cache default.
import { spawn } from "child_process";
import { existsSync, mkdirSync, writeFileSync } from "fs";
import os from "os";
import path from "path";

const base = process.env.PULSE_BASE || "http://127.0.0.1:3000";
const outDir = process.argv[2] || path.resolve("docs/screenshots/wave6");
const chromeBin = process.env.CHROME_BIN
  || path.join(os.homedir(), ".cache/ms-playwright/chromium-1248/chrome-linux64/chrome");
mkdirSync(outDir, { recursive: true });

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
const sites = (await api("/api/websites", { headers: { authorization: `Bearer ${demoToken}` } })).data;
const store = sites.find((site) => site.name === "Northwind Store");
const docs = sites.find((site) => site.name === "Pulse Docs");

const chrome = spawn(chromeBin, [
  "--headless=new", "--disable-gpu", "--no-sandbox",
  "--remote-debugging-port=9333", "--user-data-dir=/tmp/pulse-chrome-profile",
  "about:blank",
], { stdio: "ignore" });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let ws;
for (let attempt = 0; attempt < 40 && !ws; attempt++) {
  try {
    const targets = await (await fetch("http://127.0.0.1:9333/json")).json();
    const page = targets.find((target) => target.type === "page");
    if (page) ws = new WebSocket(page.webSocketDebuggerUrl);
  } catch { /* chrome still starting */ }
  if (!ws) await sleep(250);
}
await new Promise((resolve) => ws.addEventListener("open", resolve, { once: true }));
let nextId = 1;
const pending = new Map();
const consoleErrors = [];
ws.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message);
    pending.delete(message.id);
  } else if (message.method === "Runtime.consoleAPICalled"
    && ["error", "warning"].includes(message.params.type)) {
    consoleErrors.push(message.params.args.map((arg) => arg.value || arg.description || "").join(" "));
  } else if (message.method === "Runtime.exceptionThrown") {
    consoleErrors.push(message.params.exceptionDetails?.exception?.description || "exception");
  } else if (message.method === "Log.entryAdded" && message.params.entry.level === "error") {
    consoleErrors.push(message.params.entry.text);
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

async function setSession(token) {
  await send("Network.clearBrowserCookies");
  if (token) {
    await send("Network.setCookie", {
      name: "pulse_token", value: token, url: base, path: "/",
    });
  }
}

const report = [];
async function capture(name, url, { token = demoToken, width = 1440, height = 900, interact } = {}) {
  consoleErrors.length = 0;
  await setSession(token);
  await send("Emulation.setDeviceMetricsOverride", {
    width, height, deviceScaleFactor: 1, mobile: width < 600,
  });
  await send("Page.navigate", { url: base + url });
  await sleep(1600);
  if (interact) { await evaluate(interact); await sleep(1200); }
  const metrics = await send("Page.getLayoutMetrics");
  const content = metrics.result.cssContentSize;
  const shot = await send("Page.captureScreenshot", {
    format: "png", captureBeyondViewport: true,
    clip: { x: 0, y: 0, width, height: Math.min(Math.ceil(content.height), 6000), scale: 1 },
  });
  const file = path.join(outDir, `${name}.png`);
  writeFileSync(file, Buffer.from(shot.result.data, "base64"));
  const overflow = await evaluate(
    "document.documentElement.scrollWidth - window.innerWidth");
  const title = await evaluate("document.title");
  const entry = {
    name, url, width, height: Math.ceil(content.height),
    overflow, consoleErrors: [...consoleErrors], title,
  };
  report.push(entry);
  console.log(`${name}: ${width}x${entry.height} overflow=${overflow}`
    + (entry.consoleErrors.length ? ` console=${entry.consoleErrors.join(" | ")}` : ""));
  return entry;
}

const siteScreens = [
  ["insights", `/websites/${store.id}/insights`],
  ["ask", `/websites/${store.id}/ask`, {
    interact: `[...document.querySelectorAll('button')].find(b => b.textContent.includes('Top pages last 7 days'))?.click()`,
  }],
  ["alerts", `/websites/${store.id}/alerts`],
  ["alerts-new", `/websites/${store.id}/alerts`, {
    interact: `[...document.querySelectorAll('button')].find(b => b.textContent.includes('New alert'))?.click()`,
  }],
  ["reports", `/websites/${store.id}/reports`],
  ["debugger", `/websites/${store.id}/debugger`],
  ["experiments", `/websites/${store.id}/experiments`],
  ["revenue-tracking", `/websites/${store.id}/revenue-tracking`],
  ["uptime", `/websites/${store.id}/uptime`],
  ["vitals", `/websites/${store.id}/vitals`],
  ["quality", `/websites/${store.id}/quality`],
  ["badge-webhooks", `/websites/${store.id}/badge-webhooks`],
  ["overview", `/websites/${store.id}`],
  ["privacy", `/websites/${store.id}/privacy`],
  ["exports", `/websites/${store.id}/exports`],
];
const globalScreens = [
  ["rollup", "/rollup"],
  ["dashboards", "/dashboards"],
  ["dashboards-add-widget", "/dashboards", {
    interact: `[...document.querySelectorAll('button')].find(b => b.textContent.includes('Add widget'))?.click()`,
  }],
  ["getting-started", "/getting-started"],
  ["websites", "/websites"],
  ["dashboard", "/dashboard"],
];
for (const [name, url, options] of [...globalScreens, ...siteScreens]) {
  await capture(`${name}-desktop`, url, options || {});
  await capture(`${name}-phone`, url, { ...(options || {}), width: 390, height: 844 });
}
await capture("operations-desktop", "/operations", { token: adminToken });
await capture("operations-phone", "/operations", { token: adminToken, width: 390, height: 844 });
await capture("status-desktop", `/status/${store.id}?token=northwind-badge-demo`, { token: null });
await capture("status-phone", `/status/${store.id}?token=northwind-badge-demo`,
  { token: null, width: 390, height: 844 });
await capture("docs-insights-empty-desktop", `/websites/${docs.id}/insights`);
await capture("docs-uptime-empty-desktop", `/websites/${docs.id}/uptime`);

// Short viewport: the sidebar must scroll, never clip its headings or items.
await capture("sidebar-short-desktop", `/websites/${store.id}/insights`,
  { width: 1280, height: 420 });
const sidebarCheck = await evaluate(`(() => {
  const nav = document.querySelector('.sidebar-nav');
  if (!nav) return 'no sidebar';
  nav.scrollTop = nav.scrollHeight;
  const last = nav.lastElementChild.getBoundingClientRect();
  const box = nav.getBoundingClientRect();
  return { scrollable: nav.scrollHeight > nav.clientHeight,
    lastVisible: last.bottom <= box.bottom + 40, lastText: nav.lastElementChild.textContent };
})()`);
console.log("sidebar short viewport:", JSON.stringify(sidebarCheck));

writeFileSync(path.join(outDir, "capture-report.json"),
  JSON.stringify({ report, sidebarCheck }, null, 2));
const bad = report.filter((entry) => entry.overflow > 1 || entry.consoleErrors.length);
console.log(`\n${report.length} captures, ${bad.length} with overflow or console errors`);
ws.close();
chrome.kill();
process.exit(bad.length ? 1 : 0);
