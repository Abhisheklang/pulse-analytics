// Wave 6 API checks against a running Pulse with seeded demo data.
// Usage: node tests/api-wave6.mjs
// Env: PULSE_BASE (default http://127.0.0.1:3000), CRON_SECRET,
//      PULSE_SINK (default http://127.0.0.1:4010/hook)
// Delivery checks need the local sinks and PULSE_ALLOW_LOCAL_SINKS=true
// on the server. The suite creates and deletes its own rows where it can;
// alert and digest sends write history rows, like real use.
const base = process.env.PULSE_BASE || "http://127.0.0.1:3000";
const sink = process.env.PULSE_SINK || "http://127.0.0.1:4010/hook";
const cronSecret = process.env.CRON_SECRET || "pulse-local-cron-secret";
let passed = 0;
const failures = [];

function check(name, condition, detail = "") {
  if (condition) { passed += 1; console.log(`ok - ${name}`); }
  else { failures.push(name); console.log(`FAIL - ${name} ${detail}`); }
}

async function call(path, { method = "GET", token, body, headers = {} } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch { data = { text }; }
  return { status: res.status, data, text, headers: res.headers };
}

async function login(username, password) {
  const result = await call("/api/auth/login", { method: "POST", body: { username, password } });
  return result.data.token;
}

const demo = await login("demo", "demo-password");
const sara = await login("sara", "sara-password");
const arjun = await login("arjun", "arjun-password");
check("demo, sara and arjun sign in", Boolean(demo && sara && arjun));

const sites = (await call("/api/websites", { token: demo })).data;
const store = sites.find((site) => site.name === "Northwind Store");
const blog = sites.find((site) => site.name === "Field Notes");
check("seeded sites present", Boolean(store && blog));
const id = store.id;
const now = Date.now();

// Prior waves still answer.
for (const [name, path] of [
  ["overview stats", `/api/websites/${id}/stats?startAt=${now - 30 * 864e5}&endAt=${now}`],
  ["realtime", `/api/realtime/${id}`],
  ["events stats", `/api/websites/${id}/events/stats?startAt=${now - 30 * 864e5}&endAt=${now}`],
  ["goals stats", `/api/websites/${id}/goals/stats?startAt=${now - 30 * 864e5}&endAt=${now}`],
  ["teams", "/api/teams"],
  ["boards", "/api/boards"],
  ["errors stats", `/api/websites/${id}/errors/stats?startAt=${now - 30 * 864e5}&endAt=${now}`],
  ["privacy", `/api/pulse/websites/${id}/privacy`],
  ["exports", `/api/pulse/websites/${id}/exports`],
  ["import history", `/api/pulse/websites/${id}/import`],
]) {
  const result = await call(path, { token: demo });
  check(`prior wave: ${name}`, result.status === 200, `got ${result.status}`);
}

// Roll-up and onboarding.
const rollup = await call("/api/pulse/rollup?days=30", { token: demo });
check("rollup totals and sites", rollup.status === 200
  && rollup.data.sites.length >= 3 && rollup.data.totals.visitors > 0
  && rollup.data.trend.length === 30);
const rollupAnon = await call("/api/pulse/rollup");
check("rollup refuses anonymous", rollupAnon.status === 401);
const onboarding = await call("/api/pulse/onboarding", { token: demo });
check("onboarding detected complete", onboarding.status === 200
  && onboarding.data.complete === true && onboarding.data.steps.length === 4);
const onboardingPut = await call("/api/pulse/onboarding", {
  method: "PUT", token: demo, body: { dismissed: true },
});
check("onboarding update persists", onboardingPut.data.dismissed === true);
await call("/api/pulse/onboarding", { method: "PUT", token: demo, body: { dismissed: false } });

// Custom dashboards.
const dashboards = await call("/api/pulse/dashboards", { token: demo });
check("custom dashboards seeded", dashboards.status === 200 && dashboards.data.length >= 2);
const createdDash = await call("/api/pulse/dashboards", {
  method: "POST", token: demo,
  body: {
    name: "Suite dashboard",
    layout: { columns: 3, widgets: [
      { id: "a", type: "visitors", websiteId: id, title: "Visitors" },
      { id: "b", type: "top-pages", websiteId: id },
      { id: "c", type: "revenue", websiteId: id },
      { id: "d", type: "online", websiteId: id },
    ] },
  },
});
check("dashboard create", createdDash.status === 200 && createdDash.data.layout.columns === 3);
const dashId = createdDash.data.id;
const dashData = await call(`/api/pulse/dashboards/${dashId}/data?days=30`, { token: demo });
check("dashboard widget data computed", dashData.status === 200
  && dashData.data.widgets.length === 4
  && dashData.data.widgets[0].value.value > 0
  && Array.isArray(dashData.data.widgets[1].value));
const dashOther = await call(`/api/pulse/dashboards/${dashId}`, { token: sara });
check("dashboard is owner only", dashOther.status === 404);
const dashPut = await call(`/api/pulse/dashboards/${dashId}`, {
  method: "PUT", token: demo, body: { name: "Suite dashboard renamed" },
});
check("dashboard rename", dashPut.data.name === "Suite dashboard renamed");
const dashBadWidget = await call("/api/pulse/dashboards", {
  method: "POST", token: demo,
  body: { name: "Bad", layout: { columns: 2, widgets: [{ id: "x", type: "nope", websiteId: id }] } },
});
check("dashboard rejects unknown widget", dashBadWidget.status === 400);
const dashDelete = await call(`/api/pulse/dashboards/${dashId}`, { method: "DELETE", token: demo });
check("dashboard delete", dashDelete.status === 200);

// Badge, status and experiment config are public only with the token.
const badge = await call(`/api/pulse/badge/${id}?token=northwind-badge-demo`);
check("badge svg with token", badge.status === 200
  && badge.text.includes("<svg") && badge.text.includes("visitors today"));
const badgeBad = await call(`/api/pulse/badge/${id}?token=wrong`);
check("badge refuses wrong token", badgeBad.status === 404);
const status = await fetch(`${base}/status/${id}?token=northwind-badge-demo`);
check("status page with token", status.status === 200
  && (await status.text()).includes("Northwind Store"));
const statusBad = await fetch(`${base}/status/${id}`);
check("status page refuses missing token", statusBad.status === 404);
const expConfig = await call(`/api/pulse/experiments/config?websiteId=${id}`);
check("experiment config lists running only", expConfig.status === 200
  && expConfig.data.experiments.length === 1
  && expConfig.data.experiments[0].key === "checkout-button");

// Alerts.
const alerts = await call(`/api/pulse/websites/${id}/alerts`, { token: demo });
check("alerts list with history", alerts.status === 200
  && alerts.data.rules.length >= 2 && alerts.data.logs.length >= 2
  && !JSON.stringify(alerts.data).includes("demo-webhook-secret"));
const alertsSara = await call(`/api/pulse/websites/${blog.id}/alerts`, { token: sara });
check("alerts need update rights", alertsSara.status === 404);
const newAlert = await call(`/api/pulse/websites/${id}/alerts`, {
  method: "POST", token: demo,
  body: {
    name: "Suite above zero", metric: "pageviews", condition: "above",
    threshold: 0, windowHours: 24 * 30, channel: "webhook", channelTarget: sink,
    channelSecret: "suite-secret",
  },
});
check("alert create masks secret", newAlert.status === 200
  && newAlert.data.channelSecret === "••••••••");
const alertId = newAlert.data.id;
const alertToggle = await call(`/api/pulse/websites/${id}/alerts`, {
  method: "PUT", token: demo, body: { id: alertId, enabled: false },
});
check("alert toggle off", alertToggle.data.enabled === false);
await call(`/api/pulse/websites/${id}/alerts`, {
  method: "PUT", token: demo, body: { id: alertId, enabled: true },
});
const cronNoSecret = await call("/api/pulse/cron/alerts", { method: "POST" });
check("cron refuses missing secret", cronNoSecret.status === 403);
const cronAlerts = await call("/api/pulse/cron/alerts", {
  method: "POST", headers: { "x-cron-secret": cronSecret },
});
check("cron alerts evaluate and deliver to sink", cronAlerts.status === 200
  && cronAlerts.data.evaluated >= 3 && cronAlerts.data.fired >= 1
  && cronAlerts.data.results.some((r) => r.ruleId === alertId && r.delivered));
const alertDelete = await call(`/api/pulse/websites/${id}/alerts/${alertId}`, {
  method: "DELETE", token: demo,
});
check("alert delete", alertDelete.status === 200);

// Scheduled reports.
const reports = await call(`/api/pulse/websites/${id}/reports`, { token: demo });
check("digests list with history", reports.status === 200
  && reports.data.schedules.length >= 2 && reports.data.logs.length >= 1);
const daily = reports.data.schedules.find((s) => s.frequency === "daily");
const sendDigest = await call(`/api/pulse/websites/${id}/reports/${daily.id}/send`, {
  method: "POST", token: demo,
});
check("digest send now delivers to sink", sendDigest.status === 200
  && sendDigest.data.delivered === true);
const weekly = reports.data.schedules.find((s) => s.frequency === "weekly");
const sendEmailDigest = await call(`/api/pulse/websites/${id}/reports/${weekly.id}/send`, {
  method: "POST", token: demo,
});
check("email digest delivers through SMTP sink", sendEmailDigest.status === 200
  && sendEmailDigest.data.delivered === true, JSON.stringify(sendEmailDigest.data));
const newReport = await call(`/api/pulse/websites/${id}/reports`, {
  method: "POST", token: demo,
  body: { name: "Suite digest", frequency: "daily", channel: "discord", channelTarget: sink },
});
check("digest create", newReport.status === 200);
const reportDelete = await call(`/api/pulse/websites/${id}/reports`, {
  method: "DELETE", token: demo, body: { id: newReport.data.id },
});
check("digest delete on collection path", reportDelete.status === 200);
const cronReports = await call("/api/pulse/cron/reports", {
  method: "POST", headers: { "x-cron-secret": cronSecret },
});
check("cron reports runs", cronReports.status === 200 && typeof cronReports.data.due === "number");

// Ask, live, insights, quality, vitals, revenue.
const askMeta = await call(`/api/pulse/websites/${id}/ask`, { token: demo });
check("ask capabilities", askMeta.status === 200 && askMeta.data.examples.length >= 5);
const askTop = await call(`/api/pulse/websites/${id}/ask`, {
  method: "POST", token: demo, body: { question: "Top pages last 7 days" },
});
check("ask top pages with plan", askTop.data.supported === true
  && askTop.data.plan.dimension === "path" && askTop.data.rows.length > 0);
const askTotal = await call(`/api/pulse/websites/${id}/ask`, {
  method: "POST", token: demo, body: { question: "How many visitors from India last 30 days?" },
});
check("ask filtered total", askTotal.data.supported === true
  && askTotal.data.plan.filter.country === "IN");
const askRefused = await call(`/api/pulse/websites/${id}/ask`, {
  method: "POST", token: demo, body: { question: "Write me a poem about traffic" },
});
check("ask refuses unmappable question", askRefused.data.supported === false
  && askRefused.data.capabilities.length > 0);
const askSara = await call(`/api/pulse/websites/${blog.id}/ask`, {
  method: "POST", token: sara, body: { question: "Top pages last 7 days" },
});
check("ask allows view-only team member", askSara.status === 200 && askSara.data.supported === true);

const live = await call(`/api/pulse/websites/${id}/events/live?limit=10`, { token: demo });
check("live feed newest first", live.status === 200 && live.data.length === 10
  && live.data[0].createdAt >= live.data[1].createdAt);
const liveFilter = await call(`/api/pulse/websites/${id}/events/live?type=event&search=purchase`, { token: demo });
check("live feed filter", liveFilter.data.every((e) => e.type === "event"));

const insights = await call(`/api/pulse/websites/${id}/insights?days=30`, { token: demo });
check("insights cards", insights.status === 200 && insights.data.cards.length >= 4);
const quality = await call(`/api/pulse/websites/${id}/quality?days=30`, { token: demo });
check("quality finds broken and spam", quality.status === 200
  && quality.data.brokenPages.length >= 1 && quality.data.spamReferrers.length >= 1);
const vitals = await call(`/api/pulse/websites/${id}/vitals?days=30`, { token: demo });
check("vitals summary and pages", vitals.status === 200
  && vitals.data.summary.length === 5 && vitals.data.pages.length >= 3
  && vitals.data.pages[0].lcp.p75 > 0);
const revenue = await call(`/api/pulse/websites/${id}/revenue?days=30`, { token: demo });
check("revenue report", revenue.status === 200 && revenue.data.total.value > 0
  && revenue.data.byPage.length >= 1 && revenue.data.chart.length >= 28);
const revenuePutSara = await call(`/api/pulse/websites/${blog.id}/revenue`, {
  method: "PUT", token: sara, body: { currency: "EUR" },
});
check("revenue currency needs update rights", revenuePutSara.status === 404);
const revenuePut = await call(`/api/pulse/websites/${id}/revenue`, {
  method: "PUT", token: demo, body: { currency: "USD" },
});
check("revenue currency save", revenuePut.status === 200 && revenuePut.data.siteCurrency === "USD");

// Experiments.
const experiments = await call(`/api/pulse/websites/${id}/experiments`, { token: demo });
const running = experiments.data.find((e) => e.key === "checkout-button");
check("experiment results with verdicts", experiments.status === 200 && running
  && running.totalExposures >= 200
  && running.variants[0].exposures >= 30
  && ["significant", "not-significant"].includes(running.variants[1].verdict)
  && running.variants[1].pValue !== null);
const blogExperiments = await call(`/api/pulse/websites/${blog.id}/experiments`, { token: sara });
const oneExp = await call(
  `/api/pulse/websites/${blog.id}/experiments/${blogExperiments.data[0].id}`, { token: sara });
check("experiment read allows view-only", oneExp.status === 200);
const newExp = await call(`/api/pulse/websites/${id}/experiments`, {
  method: "POST", token: demo,
  body: {
    name: "Suite experiment", key: "suite-exp", conversionEvent: "purchase",
    status: "draft", variants: [{ name: "A", weight: 50 }, { name: "B", weight: 50 }],
  },
});
check("experiment create, not enough data", newExp.status === 200
  && newExp.data.variants[1].verdict === "not-enough-data");
const expDuplicate = await call(`/api/pulse/websites/${id}/experiments`, {
  method: "POST", token: demo,
  body: {
    name: "Again", key: "suite-exp", conversionEvent: "purchase",
    variants: [{ name: "A", weight: 1 }, { name: "B", weight: 1 }],
  },
});
check("experiment key unique per site", expDuplicate.status === 400);
const expPut = await call(`/api/pulse/websites/${id}/experiments/${newExp.data.id}`, {
  method: "PUT", token: demo, body: { status: "running" },
});
check("experiment status update", expPut.data.status === "running");
const expDelete = await call(`/api/pulse/websites/${id}/experiments/${newExp.data.id}`, {
  method: "DELETE", token: demo,
});
check("experiment delete", expDelete.status === 200);

// Uptime and webhooks.
const uptime = await call(`/api/pulse/websites/${id}/uptime`, { token: demo });
check("uptime state and history", uptime.status === 200 && uptime.data.monitor
  && uptime.data.checks.length >= 10 && uptime.data.uptime30d !== null);
const uptimeSara = await call(`/api/pulse/websites/${blog.id}/uptime`, { token: sara });
check("uptime needs update rights", uptimeSara.status === 404);
const probe = await call(`/api/pulse/websites/${id}/uptime`, {
  method: "PUT", token: demo,
  body: {
    url: "http://127.0.0.1:4010/health", intervalMinutes: 5,
    notifyWebhookUrl: sink, enabled: true, probeNow: true,
  },
});
check("uptime probe now against sink", probe.status === 200
  && probe.data.probe.up === true && probe.data.state === "up");
const cronUptime = await call("/api/pulse/cron/uptime", {
  method: "POST", headers: { "x-cron-secret": cronSecret },
});
check("cron uptime runs", cronUptime.status === 200 && typeof cronUptime.data.due === "number");

const webhooks = await call(`/api/pulse/websites/${id}/webhooks`, { token: demo });
check("badge and webhook state, secret masked", webhooks.status === 200
  && webhooks.data.badge.enabled === true
  && webhooks.data.webhook.secret === "••••••••"
  && webhooks.data.deliveries.length >= 1);
const sendEvent = await call("/api/send", {
  method: "POST",
  body: {
    type: "event",
    payload: {
      website: id, name: "suite-forward-check", url: "/suite",
      hostname: "shop.example.com", data: { source: "suite" },
    },
  },
});
check("ingestion accepts event", sendEvent.status === 200);
const webhooksAfter = await call(`/api/pulse/websites/${id}/webhooks`, { token: demo });
check("event forwarded and logged", webhooksAfter.data.deliveries
  .some((row) => row.eventName === "suite-forward-check" && row.ok));
const webhookPut = await call(`/api/pulse/websites/${blog.id}/webhooks`, {
  method: "PUT", token: demo,
  body: { url: sink, events: ["event"], secret: "blog-secret", enabled: true },
});
check("webhook save on second site", webhookPut.status === 200
  && webhookPut.data.webhook.hasSecret === true);
const webhookDelete = await call(`/api/pulse/websites/${blog.id}/webhooks`, {
  method: "DELETE", token: demo,
});
check("webhook delete", webhookDelete.status === 200 && webhookDelete.data.webhook === null);

// Admin-only operations.
for (const [name, path, options] of [
  ["settings read", "/api/pulse/settings", {}],
  ["scheduler read", "/api/pulse/scheduler", {}],
  ["audit read", "/api/pulse/audit", {}],
  ["test email", "/api/pulse/settings/test-email", { method: "POST", body: { to: "demo@example.com" } }],
]) {
  const result = await call(path, { token: demo, ...options });
  check(`admin only: ${name}`, result.status === 403, `got ${result.status}`);
}
const arjunAlerts = await call(`/api/pulse/websites/${blog.id}/alerts`, { token: arjun });
check("team member can read alert config", arjunAlerts.status === 200);


// Admin operations: scheduler, mail settings, audit. The seeded admin
// must change password first; the suite does that once and reuses the
// new password on later runs.
let admin = await login("admin", process.env.ADMIN_PASSWORD || "suite-admin-password");
if (!admin) {
  admin = await login("admin", "change-me-now");
  if (admin) {
    const changed = await call("/api/me/password", {
      method: "POST", token: admin,
      body: { currentPassword: "change-me-now", newPassword: "suite-admin-password" },
    });
    check("admin forced password change", changed.status === 200);
    admin = await login("admin", "suite-admin-password");
  }
}
check("admin signs in", Boolean(admin));
if (admin) {
  const settings = await call("/api/pulse/settings", { token: admin });
  check("mail settings read, password masked", settings.status === 200
    && settings.data.configured === true && settings.data.smtpPassword === null);
  const settingsPut = await call("/api/pulse/settings", {
    method: "PUT", token: admin,
    body: { smtpHost: "127.0.0.1", smtpPort: 4025, fromName: "Pulse", fromEmail: "pulse@example.com" },
  });
  check("mail settings save", settingsPut.status === 200 && settingsPut.data.configured === true);
  const testEmail = await call("/api/pulse/settings/test-email", {
    method: "POST", token: admin, body: { to: "demo@example.com" },
  });
  check("test email through SMTP sink", testEmail.status === 200);
  const scheduler = await call("/api/pulse/scheduler", { token: admin });
  check("scheduler state with four jobs", scheduler.status === 200
    && scheduler.data.jobs.length === 4 && scheduler.data.logs.length >= 1);
  const schedulerPut = await call("/api/pulse/scheduler", {
    method: "PUT", token: admin, body: { alertsIntervalMinutes: 15 },
  });
  check("scheduler interval save", schedulerPut.status === 200
    && schedulerPut.data.config.alertsIntervalMinutes === 15);
  const runJob = await call("/api/pulse/scheduler", {
    method: "POST", token: admin, body: { job: "uptime" },
  });
  check("scheduler run one job", runJob.status === 200 && runJob.data.result.ok === true);
  const auditLog = await call("/api/pulse/audit?limit=20", { token: admin });
  check("audit log newest first", auditLog.status === 200 && auditLog.data.length >= 5
    && auditLog.data[0].createdAt >= auditLog.data[1].createdAt);
  const auditFilter = await call("/api/pulse/audit?action=scheduler", { token: admin });
  check("audit log filter", auditFilter.data.every((row) => row.action.includes("scheduler")));
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log("Failed:", failures.join("; "));
  process.exit(1);
}
