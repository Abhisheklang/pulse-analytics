// Wave 7 screenshots from the running app, desktop and phone, full page.
// Also reports console errors and horizontal overflow per screen.
// Usage: node tests/screenshots-wave6.mjs [output-dir]
// Needs Chrome or Chromium: CHROME_BIN, or the Playwright cache default.
import { spawn } from "child_process";
import { existsSync, mkdirSync, writeFileSync } from "fs";
import os from "os";
import path from "path";

const base = process.env.PULSE_BASE || "http://127.0.0.1:3000";
const outDir = process.argv[2] || path.resolve("docs/screenshots/wave7");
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
  "--remote-debugging-port=9334", "--user-data-dir=/tmp/pulse-chrome-profile",
  "about:blank",
], { stdio: "ignore" });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let ws;
for (let attempt = 0; attempt < 40 && !ws; attempt++) {
  try {
    const targets = await (await fetch("http://127.0.0.1:9334/json")).json();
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

const teams = (await api("/api/teams", { headers: { authorization: `Bearer ${demoToken}` } })).data;
const team = teams[0];
const adminUsers = (await api("/api/admin/users", { headers: { authorization: `Bearer ${adminToken}` } })).data.data;
const maya = adminUsers.find((user) => user.username === "maya");
const mayaLogin = await api("/api/auth/login", {
  method: "POST", body: { username: "maya", password: "maya-password" },
});
const partialToken = mayaLogin.data.partialToken;

const demoScreens = [
  ["settings-preferences", "/settings/preferences"],
  ["settings-profile", "/settings/profile"],
  ["settings-security", "/settings/security"],
  ["settings-security-setup", "/settings/security", {
    interact: `[...document.querySelectorAll('button')].find(b => b.textContent.includes('Set up two-factor'))?.click()`,
  }],
  ["settings-api-keys", "/settings/api-keys"],
  ["settings-api-keys-create", "/settings/api-keys", {
    interact: `[...document.querySelectorAll('button')].find(b => b.textContent.includes('Create key'))?.click()`,
  }],
  ["settings-teams", "/settings/teams"],
  ["settings-team-detail", `/settings/teams/${team.id}`],
  ["settings-websites", "/settings/websites"],
  ["settings-website-detail", `/settings/websites/${store.id}`],
  ["website-settings-alias", `/websites/${store.id}/settings`],
  ["console", `/console/${store.id}`],
  ["overview", `/websites/${store.id}`],
  ["websites", "/websites"],
];
const adminScreens = [
  ["admin-users", "/admin/users"],
  ["admin-users-create", "/admin/users", {
    interact: `[...document.querySelectorAll('button')].find(b => b.textContent.includes('Create user'))?.click()`,
  }],
  ["admin-user-detail", `/admin/users/${maya.id}`],
  ["admin-user-security", `/admin/users/${maya.id}`, {
    interact: `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Security')?.click()`,
  }],
  ["admin-user-websites", `/admin/users/${maya.id}`, {
    interact: `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Websites')?.click()`,
  }],
  ["admin-websites", "/admin/websites"],
  ["admin-website-detail", `/admin/websites/${store.id}`],
  ["admin-teams", "/admin/teams"],
  ["admin-team-detail", `/admin/teams/${team.id}`],
  ["admin-security", "/admin/security"],
  ["admin-audit", "/admin/audit"],
  ["admin-scheduler", "/admin/scheduler"],
  ["admin-settings", "/admin/settings"],
];
for (const [name, url, options] of demoScreens) {
  await capture(`${name}-desktop`, url, options || {});
  await capture(`${name}-phone`, url, { ...(options || {}), width: 390, height: 844 });
}
// The setup dialog issued a pending secret for demo. Cancel it so the
// captured secret can never be used.
await api("/api/2fa/setup/cancel", {
  method: "POST", headers: { authorization: `Bearer ${demoToken}` }, body: {},
});
for (const [name, url, options] of adminScreens) {
  await capture(`${name}-desktop`, url, { token: adminToken, ...(options || {}) });
  await capture(`${name}-phone`, url, { token: adminToken, ...(options || {}), width: 390, height: 844 });
}
await capture("login-desktop", "/login", { token: null });
await capture("login-phone", "/login", { token: null, width: 390, height: 844 });
const twoFactorInteract =
  `sessionStorage.setItem('pulse_partial_token', ${JSON.stringify(partialToken)}); location.href = '/login/two-factor'`;
await capture("login-two-factor-desktop", "/login", { token: null, interact: twoFactorInteract });
await capture("login-two-factor-phone", "/login",
  { token: null, width: 390, height: 844, interact: twoFactorInteract });
await capture("sso-desktop", "/sso", { token: null });
await capture("sso-phone", "/sso", { token: null, width: 390, height: 844 });

// Standing UI rules, checked in the live page.
await capture("sidebar-short-desktop", "/settings/security", { width: 1280, height: 420 });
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

await capture("overview-metrics-desktop", `/websites/${store.id}`);
const metricCheck = await evaluate(`(() => {
  const cells = [...document.querySelectorAll('.metric-cell')];
  const values = cells.map((cell) => {
    const value = cell.querySelector('.stat-value');
    return value ? Math.round(value.getBoundingClientRect().top) : null;
  });
  const context = document.querySelector('.topbar-context')?.textContent || '';
  const demoLabel = document.querySelector('.topbar-user')?.textContent || '';
  return { valueTops: values, aligned: new Set(values).size <= 1, context, demoLabel };
})()`);
console.log("overview metrics:", JSON.stringify(metricCheck));

await capture("admin-topbar-desktop", "/admin/users", { token: adminToken });
const adminTopbar = await evaluate(`(() => ({
  context: document.querySelector('.topbar-context')?.textContent || '',
  demoLabel: document.querySelector('.topbar-user')?.textContent || '',
}))()`);
console.log("admin topbar:", JSON.stringify(adminTopbar));

writeFileSync(path.join(outDir, "capture-report.json"),
  JSON.stringify({ report, sidebarCheck, metricCheck, adminTopbar }, null, 2));
const bad = report.filter((entry) => entry.overflow > 1 || entry.consoleErrors.length);
console.log(`\n${report.length} captures, ${bad.length} with overflow or console errors`);
ws.close();
chrome.kill();
process.exit(bad.length ? 1 : 0);
