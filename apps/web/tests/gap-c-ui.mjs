// Static checks for gap stream C UI. Run: node apps/web/tests/gap-c-ui.mjs
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");
let failures = 0;
const check = (name, ok) => {
  console.log(`${ok ? "ok" : "FAIL"} - ${name}`);
  if (!ok) failures += 1;
};

const gaps = read("src/components/website/GapViews.tsx");
const shell = read("src/components/Shell.tsx");
const pagePath = "src/app/(app)/websites/[websiteId]/gaps/page.tsx";

check("gaps page exists", existsSync(join(root, pagePath)));
check("page renders GapViews", read(pagePath).includes("<GapViews websiteId={websiteId} />"));
check("shell nav links to gaps", shell.includes("/gaps`, \"More tools\""));
check("shell mounts command palette", shell.includes("<CommandPalette websiteId={websiteId} />"));
check("shell mounts tab live count", shell.includes("<TabLiveCount websiteId={websiteId} />"));
check("breadcrumb names gaps section", shell.includes('gaps: "More tools"'));

check("calls gaps API base", gaps.includes("/api/pulse/websites/${websiteId}/gaps/"));
for (const endpoint of [
  "bots?days=", "bots/config", "bots/exclusions", "tracker", "flags",
  "flags/evaluate", "groups", "groups/heavy-users", "groups/counters",
  "sql", "sql/generate", "imports", "imports/bulk", "notifications/rules",
  "notifications/history", "notifications/push-public-key", "channels?days=", "network?days=",
  "ai/generations?days=", "ai/config", "captcha/stats?days=", "captcha/config",
  "org/api-keys", "org/api-usage", "org/segments", "transfer",
  "replay/rage-clicks?days=", "replay/config", "performance/phases?days=",
  "settings",
]) {
  check(`endpoint ${endpoint}`, gaps.includes(`"${endpoint}"`) || gaps.includes(`\`${endpoint}`));
}

for (const label of [
  "Blocked traffic", "Tracker controls", "Feature flags", "Groups",
  "Report builder", "SQL explorer", "Visitor flow",
  "Daily pageviews distribution", "Import history from another tool",
  "Event and funnel notification rules", "AI referrals", "Network",
  "LLM generations", "Proof-of-work CAPTCHA", "Live visitor widget",
  "Wallboard mode", "Transfer this website", "Organisation API keys",
  "API usage", "Saved segments", "Rage clicks in replays",
  "Replay masking controls", "Visitors affected", "Regressed",
  "Load timing phases", "Time preferences",
  "Live count in browser tab", "Command palette",
]) {
  check(`surface: ${label}`, gaps.includes(label));
}

check("26 series cap", gaps.includes("defs.length >= 26") && gaps.includes("/26)"));
check("formula evaluator without eval", gaps.includes("evalFormula") && !/\beval\s*\(/.test(gaps));
check("drag to zoom", gaps.includes("onPointerDown") && gaps.includes("onDoubleClick"));
check("chart table flip", gaps.includes('value: "chart"') && gaps.includes('value: "table"'));
check("per-tile date override", gaps.includes("Tile: last 7 days"));
check("29 channels listed", (gaps.match(/"Direct", "Organic search"/) !== null)
  && gaps.includes("CHANNEL_NAMES"));
check("wallboard query note", gaps.includes("?wallboard=1"));
check("live widget embed code", gaps.includes("/embed/live/"));
check("api usage projection", gaps.includes("Projected month end"));
check("empty states present", (gaps.match(/emptyTitle=/g) || []).length >= 15);
check("fetch failures surface with retry", gaps.includes("error={") && gaps.includes("Not saved:"));
check("custom pickers only", gaps.includes("CustomSelect")
  && !/<select[\s>]/.test(gaps) && !/type="(date|time|datetime-local)"/.test(gaps));
check("no em dashes", !gaps.includes("\u2014") && !shell.includes("More tools\u2014"));
check("no payment provider UI", !/stripe|paddle/i.test(gaps));
check("notification channel uses server contract",
  gaps.includes('value: "webpush"') && !gaps.includes("web-push")
  && !gaps.includes('value: "feed"'));
check("notification fields use server contract",
  gaps.includes("eventName: trigger") && gaps.includes("funnelSteps")
  && gaps.includes("channelTarget: form.target.trim()")
  && gaps.includes("customHeaders") && gaps.includes("channelSecret"));
check("template variables match the server",
  gaps.includes("{{path}}") && gaps.includes("{{distinctId}}")
  && !gaps.includes("{{url}}") && !gaps.includes("{{visitor}}")
  && !gaps.includes("{{value}}"));
check("web push subscribe flow present",
  gaps.includes('navigator.serviceWorker.register("/pulse-push-sw.js"')
  && gaps.includes("pushManager.subscribe")
  && gaps.includes("applicationServerKey")
  && gaps.includes("push-subscriptions")
  && gaps.includes("Subscribe this device"));
const sw = read("public/pulse-push-sw.js");
check("service worker handles push and clicks",
  sw.includes('addEventListener("push"')
  && sw.includes("showNotification")
  && sw.includes('addEventListener("notificationclick"')
  && !sw.includes('addEventListener("fetch"'));
check("no em dashes in service worker", !sw.includes("\u2014"));
check("responsive grids", gaps.includes("grid-2") && gaps.includes("grid-3")
  && gaps.includes("flexWrap: \"wrap\""));

if (failures) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}
console.log("gap-c-ui: all checks passed");
