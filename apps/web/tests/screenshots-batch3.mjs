// Batch three screenshots from the running app: every new or changed
// screen, desktop and phone, full page, scrolled through, tabs, dialogs
// and custom pickers opened, with console, network and server log
// errors recorded per screen.
// Usage: node tests/screenshots-batch3.mjs [output-dir]
import { spawn } from "child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "fs";
import os from "os";
import path from "path";

const base = process.env.PULSE_BASE || "http://127.0.0.1:3000";
const outDir = process.argv[2] || path.resolve("docs/screenshots/batch3");
const serverLog = process.env.PULSE_SERVER_LOG || "/tmp/pulse-batch3-server.log";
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
const login = await api("/api/auth/login", {
  method: "POST", body: { username: "demo", password: "demo-password" },
});
const demoToken = login.data.token;
const auth = { authorization: `Bearer ${demoToken}` };
const sites = (await api("/api/websites", { headers: auth })).data;
const store = sites.find((site) => site.name === "Northwind Store") || sites[0];
const W = `/websites/${store.id}`;

const clickText = (text) => `[...document.querySelectorAll('button, a')]
  .find((el) => el.textContent.trim().startsWith(${JSON.stringify(text)}))?.click()`;
const openPicker = (label) => `document.querySelector(
  'button.picker-trigger[aria-label=${JSON.stringify(label)}]')?.click()`;
const pickOption = (label, option) => `(async () => {
  document.querySelector('button.picker-trigger[aria-label=${JSON.stringify(label)}]')?.click();
  await new Promise((r) => setTimeout(r, 350));
  [...document.querySelectorAll('.picker-item')]
    .find((el) => el.textContent.trim() === ${JSON.stringify(option)})?.click();
})()`;

const screens = [
  ["overview", W, "demo"],
  ["search-keywords", `${W}/searches`, "demo"],
  ["search-keywords-period", `${W}/searches`, "demo", openPicker("Period")],
  ["engagement-scroll", `${W}/engagement`, "demo", clickText("Scroll depth")],
  ["engagement-outbound", `${W}/engagement`, "demo", clickText("Outbound links")],
  ["engagement-downloads", `${W}/engagement`, "demo", clickText("Downloads")],
  ["engagement-forms", `${W}/engagement`, "demo", clickText("Forms")],
  ["monthly-cohorts", `${W}/monthly-cohorts`, "demo"],
  ["monthly-cohorts-picker", `${W}/monthly-cohorts`, "demo", openPicker("Cohort months")],
  ["api-keys", "/settings/api-keys", "demo"],
  ["api-keys-create", "/settings/api-keys", "demo",
    `(async () => { ${clickText("Create key")};
       await new Promise((r) => setTimeout(r, 500));
       document.querySelector('button.picker-trigger[aria-label="API key scope"]')?.click(); })()`],
  ["import", `${W}/import`, "demo"],
  ["import-preview", `${W}/import`, "demo",
    `(async () => { ${clickText("Use the sample")};
       await new Promise((r) => setTimeout(r, 400));
       ${clickText("Preview rows")};
       await new Promise((r) => setTimeout(r, 900)); })()`],
  ["privacy", `${W}/privacy`, "demo"],
  ["privacy-retention-picker", `${W}/privacy`, "demo", openPicker("Retention period")],
  ["badge-status-webhooks", `${W}/badge-webhooks`, "demo"],
  ["public-status", "/status/northwind-store-8f42c1", "none"],
  ["uptime", `${W}/uptime`, "demo"],
];

const chrome = spawn(chromeBin, [
  "--headless=new", "--disable-gpu", "--no-sandbox",
  "--remote-debugging-port=9338", "--user-data-dir=/tmp/pulse-chrome-batch3",
  "about:blank",
], { stdio: "ignore" });
let ws;
for (let attempt = 0; attempt < 40 && !ws; attempt++) {
  try {
    const targets = await (await fetch("http://127.0.0.1:9338/json")).json();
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
  if (kind === "demo") {
    await send("Network.setCookie", {
      name: "pulse_token", value: demoToken, url: base, path: "/",
    });
  }
}
function logSize() {
  try { return existsSync(serverLog) ? statSync(serverLog).size : 0; } catch { return 0; }
}
function logSince(offset) {
  try {
    return readFileSync(serverLog, "utf8").slice(offset).split("\n")
      .filter((line) => /error|failed|exception/i.test(line) && !/Ready|Starting/.test(line));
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
  if (interact) { await evaluate(interact); await sleep(1100); }
  const tabCount = await evaluate(
    "document.querySelectorAll('[role=tab]').length") || 0;
  for (let i = 0; i < Math.min(tabCount, 12); i++) {
    await evaluate(`document.querySelectorAll('[role=tab]')[${i}]?.click()`);
    await sleep(300);
  }
  if (interact) { await evaluate(interact); await sleep(700); }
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
  if (interact) { await evaluate(interact); await sleep(700); }
  const metrics = await send("Page.getLayoutMetrics");
  const content = metrics.result.cssContentSize;
  const shot = await send("Page.captureScreenshot", {
    format: "png", captureBeyondViewport: true,
    clip: { x: 0, y: 0, width, height: Math.min(Math.ceil(content.height), 9000), scale: 1 },
  });
  writeFileSync(path.join(outDir, `${name}.png`), Buffer.from(shot.result.data, "base64"));
  const overflow = await evaluate(
    "document.documentElement.scrollWidth - window.innerWidth");
  const heading = await evaluate(
    "document.querySelector('h1')?.textContent?.trim() || document.title");
  const expected410 = false;
  const entry = {
    name, url, width, height: Math.ceil(content.height), overflow, heading,
    tabsClicked: Math.min(tabCount, 12),
    consoleErrors: [...new Set(consoleErrors)].filter(
      (e) => !(expected410 && e.includes("410"))),
    networkFailures: [...new Set(networkFailures)].filter(
      (e) => !(expected410 && e.startsWith("410"))),
    serverErrors: logSince(logOffset),
  };
  report.push(entry);
  const problems = entry.consoleErrors.length + entry.networkFailures.length
    + entry.serverErrors.length;
  console.log(`${name}: ${width}x${entry.height} overflow=${overflow}`
    + (problems ? ` PROBLEMS ${JSON.stringify(entry.consoleErrors)}`
      + ` ${JSON.stringify(entry.networkFailures)} ${JSON.stringify(entry.serverErrors)}` : ""));
}

for (const [name, url, kind, interact] of screens) {
  await capture(`${name}-desktop`, url, kind, 1440, 900, interact);
  await capture(`${name}-phone`, url, kind, 390, 844, interact);
}
writeFileSync(path.join(outDir, "capture-report.json"),
  JSON.stringify({ screens: screens.length, captures: report }, null, 2));
const bad = report.filter((entry) => entry.consoleErrors.length
  || entry.networkFailures.length || entry.serverErrors.length || entry.overflow > 1);
console.log(`\n${report.length} captures, ${bad.length} with problems`);
for (const entry of bad) console.log("PROBLEM", entry.name, entry.overflow,
  entry.consoleErrors, entry.networkFailures, entry.serverErrors);
chrome.kill();
process.exit(bad.length ? 1 : 0);
