// Records docs/pulse-walkthrough.webm from the running app: overview,
// search keywords, engagement tabs, monthly cohorts, CSV import preview,
// privacy and retention, the public status page, uptime, broken pages,
// slowest pages by LCP, the campaign link builder, comparing two
// websites, the monthly PDF report schedule, the bot filter, deploy
// annotations, insights, Ask Pulse, API key scopes and the roll-up.
// Frames come from Chrome
// screencast; ffmpeg encodes them. Usage:
//   node tests/record-walkthrough.mjs [output.webm]
import { spawn, execFileSync } from "child_process";
import { mkdirSync, writeFileSync, rmSync } from "fs";
import os from "os";
import path from "path";

const base = process.env.PULSE_BASE || "http://127.0.0.1:3000";
const output = process.argv[2] || path.resolve("docs/pulse-walkthrough.webm");
const framesDir = "/tmp/pulse-walkthrough-frames";
rmSync(framesDir, { recursive: true, force: true });
mkdirSync(framesDir, { recursive: true });
const chromeBin = process.env.CHROME_BIN
  || path.join(os.homedir(), ".cache/ms-playwright/chromium-1248/chrome-linux64/chrome");

const login = await fetch(base + "/api/auth/login", {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ username: "demo", password: "demo-password" }),
}).then((res) => res.json());
const sites = await fetch(base + "/api/websites", {
  headers: { authorization: `Bearer ${login.token}` },
}).then((res) => res.json());
const store = sites.find((site) => site.name === "Northwind Store");

const chrome = spawn(chromeBin, [
  "--headless=new", "--disable-gpu", "--no-sandbox",
  "--remote-debugging-port=9335", "--user-data-dir=/tmp/pulse-chrome-record",
  "about:blank",
], { stdio: "ignore" });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let ws;
for (let attempt = 0; attempt < 40 && !ws; attempt++) {
  try {
    const targets = await (await fetch("http://127.0.0.1:9335/json")).json();
    const page = targets.find((target) => target.type === "page");
    if (page) ws = new WebSocket(page.webSocketDebuggerUrl);
  } catch { /* starting */ }
  if (!ws) await sleep(250);
}
await new Promise((resolve) => ws.addEventListener("open", resolve, { once: true }));
let nextId = 1;
const pending = new Map();
const frames = [];
ws.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message);
    pending.delete(message.id);
  } else if (message.method === "Page.screencastFrame") {
    frames.push({ data: message.params.data, at: Date.now() });
    send("Page.screencastFrameAck", { sessionId: message.params.sessionId });
  }
});
function send(method, params = {}) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve) => pending.set(id, resolve));
}
await send("Page.enable");
await send("Network.enable");
await send("Emulation.setDeviceMetricsOverride",
  { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
await send("Network.setCookie",
  { name: "pulse_token", value: login.token, url: base, path: "/" });
await send("Page.startScreencast",
  { format: "jpeg", quality: 80, maxWidth: 1280, maxHeight: 800, everyNthFrame: 1 });

// A visible cursor that glides at a human pace, so the recording shows
// where the viewer is being led instead of jumping between screens.
let cursor = { x: 640, y: 400 };
async function showCursor() {
  await send("Runtime.evaluate", {
    expression: `(() => {
      if (document.getElementById('pulse-record-cursor')) return;
      const el = document.createElement('div');
      el.id = 'pulse-record-cursor';
      el.style.cssText = 'position:fixed;z-index:99999;width:18px;height:18px;'
        + 'border-radius:50%;background:rgba(79,70,229,.85);border:2px solid #fff;'
        + 'box-shadow:0 1px 6px rgba(0,0,0,.35);pointer-events:none;'
        + 'transform:translate(-50%,-50%);left:${cursor.x}px;top:${cursor.y}px';
      document.body.appendChild(el);
    })()`,
  });
}
async function moveCursor(x, y, ms = 800) {
  const from = { ...cursor };
  const steps = Math.max(8, Math.round(ms / 50));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const eased = t * t * (3 - 2 * t);
    cursor = { x: from.x + (x - from.x) * eased, y: from.y + (y - from.y) * eased };
    await send("Input.dispatchMouseEvent",
      { type: "mouseMoved", x: cursor.x, y: cursor.y });
    await send("Runtime.evaluate", {
      expression: `(() => { const el = document.getElementById('pulse-record-cursor');
        if (el) { el.style.left = '${cursor.x}px'; el.style.top = '${cursor.y}px'; } })()`,
    });
    await sleep(ms / steps);
  }
}
async function clickCursor() {
  await send("Input.dispatchMouseEvent",
    { type: "mousePressed", x: cursor.x, y: cursor.y, button: "left", clickCount: 1 });
  await sleep(120);
  await send("Input.dispatchMouseEvent",
    { type: "mouseReleased", x: cursor.x, y: cursor.y, button: "left", clickCount: 1 });
}
async function visit(url, waitMs = 2600) {
  await send("Page.navigate", { url: base + url });
  await sleep(waitMs);
  await showCursor();
}
async function scrollDown() {
  await send("Runtime.evaluate", {
    expression: "window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' })",
  });
  await sleep(1600);
  await send("Runtime.evaluate", { expression: "window.scrollTo({ top: 0, behavior: 'smooth' })" });
  await sleep(1200);
}
async function clickText(text) {
  const found = await send("Runtime.evaluate", {
    expression: `(() => { const b = [...document.querySelectorAll('button, a')]
      .find((el) => el.textContent.trim().startsWith(${JSON.stringify(text)}));
      if (!b) return null; const r = b.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`,
    returnByValue: true,
  });
  const point = found.result?.result?.value;
  if (point) {
    await moveCursor(point.x, point.y, 850);
    await sleep(250);
    await clickCursor();
    await sleep(900);
  }
}
await visit(`/websites/${store.id}`, 3000);
await moveCursor(760, 300, 900);
await sleep(600);
await moveCursor(980, 520, 900);
await scrollDown();
await visit(`/websites/${store.id}/searches`, 3200);
await moveCursor(720, 380, 850);
await sleep(700);
await scrollDown();
await visit(`/websites/${store.id}/engagement`, 3200);
await clickText("Outbound links");
await clickText("Downloads");
await clickText("Forms");
await scrollDown();
await visit(`/websites/${store.id}/monthly-cohorts`, 3200);
await moveCursor(760, 420, 850);
await sleep(700);
await scrollDown();
await visit(`/websites/${store.id}/import`, 3200);
await clickText("Use the sample");
await clickText("Preview rows");
await sleep(900);
await visit(`/websites/${store.id}/privacy`, 3200);
await moveCursor(620, 380, 850);
await sleep(600);
await scrollDown();
await visit(`/websites/${store.id}/badge-webhooks`, 3200);
await scrollDown();
await visit(`/status/northwind-store-8f42c1`, 3200);
await moveCursor(700, 360, 850);
await sleep(600);
await scrollDown();
await visit(`/websites/${store.id}/uptime`, 4200);
await moveCursor(760, 330, 800);
await sleep(600);
await visit(`/websites/${store.id}/broken-pages`);
await moveCursor(720, 380, 800);
await sleep(500);
await visit(`/websites/${store.id}/vitals`);
await moveCursor(760, 420, 800);
await sleep(500);
await scrollDown();
await visit(`/websites/${store.id}/campaign-links`);
await moveCursor(620, 420, 800);
await sleep(500);
await visit("/compare-websites");
await moveCursor(760, 380, 800);
await scrollDown();
await visit(`/websites/${store.id}/reports`, 4200);
const previewButton = await send("Runtime.evaluate", {
  expression: `(async () => {
    for (let i = 0; i < 30; i++) {
      const b = [...document.querySelectorAll('button')]
        .find((el) => el.textContent.trim() === 'Preview');
      if (b) { const r = b.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
      await new Promise((r) => setTimeout(r, 300));
    }
    return null;
  })()`,
  awaitPromise: true,
  returnByValue: true,
});
const previewPoint = previewButton.result?.result?.value;
if (previewPoint) {
  await moveCursor(previewPoint.x, previewPoint.y, 900);
  await sleep(300);
  await clickCursor();
}
await sleep(2600);
await visit(`/websites/${store.id}/quality`);
await moveCursor(720, 360, 800);
await sleep(500);
await visit(`/websites/${store.id}/badge-webhooks`);
await moveCursor(700, 520, 800);
await scrollDown();
await visit(`/websites/${store.id}/insights`);
await moveCursor(700, 340, 800);
await sleep(500);
await visit(`/websites/${store.id}/ask`);
const askButton = await send("Runtime.evaluate", {
  expression: `(() => { const b = [...document.querySelectorAll('button')]
    .find((el) => el.textContent.includes('Top pages last 7 days'));
    if (!b) return null; const r = b.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`,
  returnByValue: true,
});
const askPoint = askButton.result?.result?.value;
if (askPoint) {
  await moveCursor(askPoint.x, askPoint.y, 900);
  await sleep(300);
  await clickCursor();
}
await sleep(2200);
await visit(`/websites/${store.id}/experiments`);
await moveCursor(720, 380, 800);
await visit("/rollup");
await scrollDown();
await visit("/settings/preferences");
await moveCursor(640, 360, 800);
await visit("/settings/security");
await visit("/settings/api-keys");
await visit(`/console/${store.id}`);
await moveCursor(700, 400, 800);
await sleep(600);
await send("Page.stopScreencast");
await sleep(400);
ws.close();
chrome.kill();

if (!frames.length) throw new Error("No frames captured");
// Resample to a steady 10 fps using frame timestamps.
const start = frames[0].at;
const duration = (frames[frames.length - 1].at - start) / 1000;
const fps = 10;
let index = 0;
for (let t = 0; t < duration; t += 1 / fps) {
  while (index + 1 < frames.length && (frames[index + 1].at - start) / 1000 <= t) index++;
  const name = `frame-${String(Math.round(t * fps)).padStart(5, "0")}.jpg`;
  writeFileSync(path.join(framesDir, name), Buffer.from(frames[index].data, "base64"));
}
execFileSync("ffmpeg", [
  "-y", "-framerate", String(fps), "-i", path.join(framesDir, "frame-%05d.jpg"),
  "-c:v", "libvpx-vp9", "-b:v", "900k", "-pix_fmt", "yuv420p", output,
], { stdio: "inherit" });
console.log(`Wrote ${output}: ${duration.toFixed(1)}s from ${frames.length} frames`);
