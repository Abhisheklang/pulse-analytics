// Batch two API checks against a running Pulse with seeded demo data:
// uptime down time, broken pages, slow pages by LCP, campaign link
// builder, side by side website comparison, monthly PDF report, bot
// filter toggle and the deploy annotation webhook.
// Usage: node tests/api-batch2.mjs
// Server needs PULSE_ALLOW_LOCAL_SINKS=true and CRON_SECRET set.
import { startSinks } from "./sinks.mjs";

const base = process.env.PULSE_BASE || "http://127.0.0.1:3000";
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
  const result = await call("/api/auth/login", {
    method: "POST", body: { username, password },
  });
  return result.data.token;
}

const sinks = await startSinks();
try {
  const demo = await login("demo", "demo-password");
  const sara = await login("sara", "sara-password");
  const viewer = await login("viewer", "viewer-password");
  check("demo, sara and viewer sign in", Boolean(demo && sara && viewer));
  const sites = (await call("/api/websites", { token: demo })).data;
  const store = sites.find((site) => site.name === "Northwind Store");
  const blog = sites.find((site) => site.name === "Field Notes");
  const docs = sites.find((site) => site.name === "Pulse Docs");
  check("seeded sites present", Boolean(store && blog && docs));
  const id = store.id;

  // A share link for the share-surface checks below.
  const share = await call(`/api/websites/${id}/shares`, {
    method: "POST", token: demo, body: { name: "Batch two share" },
  });
  const exchange = await call("/api/share", {
    method: "POST", body: { slug: share.data.slug },
  });
  const shareHeaders = {
    "x-pulse-share-token": exchange.data.token,
    "x-pulse-share-context": share.data.slug,
  };
  check("share link issued for surface checks", exchange.status === 200);

  // 1. Uptime check with down time.
  // Probe first so a monitor left down by an earlier sink outage recovers.
  const beforeProbe = await call(`/api/pulse/websites/${id}/uptime`, { token: demo });
  if (beforeProbe.data.monitor) {
    await call(`/api/pulse/websites/${id}/uptime`, {
      method: "PUT", token: demo,
      body: {
        url: beforeProbe.data.monitor.url,
        intervalMinutes: beforeProbe.data.monitor.intervalMinutes,
        notifyWebhookUrl: beforeProbe.data.monitor.notifyWebhookUrl,
        enabled: true, probeNow: true,
      },
    });
  }
  const uptime = await call(`/api/pulse/websites/${id}/uptime`, { token: demo });
  check("uptime shows seeded down time", uptime.status === 200
    && uptime.data.downtime24hMinutes >= 42
    && uptime.data.downtime30dMinutes >= 42
    && uptime.data.state === "up",
    JSON.stringify(uptime.data).slice(0, 200));
  check("incident carries its duration", uptime.data.incidents
    .some((incident) => incident.durationMinutes === 42));
  // Sara is view-only on the team blog, not on the store.
  const uptimeSara = await call(`/api/pulse/websites/${blog.id}/uptime`,
    { token: sara });
  check("view-only member can read uptime", uptimeSara.status === 200);
  const uptimeViewer = await call(`/api/pulse/websites/${id}/uptime`, { token: viewer });
  check("viewer cannot read another site uptime", uptimeViewer.status === 404);
  const uptimeShare = await call(`/api/pulse/websites/${id}/uptime`,
    { headers: shareHeaders });
  check("share token cannot read uptime", uptimeShare.status === 401,
    `got ${uptimeShare.status}`);
  const badMonitor = await call(`/api/pulse/websites/${id}/uptime`, {
    method: "PUT", token: demo,
    body: { url: "javascript:alert(1)", intervalMinutes: 5 },
  });
  check("monitor refuses a javascript address", badMonitor.status === 400);
  const credMonitor = await call(`/api/pulse/websites/${id}/uptime`, {
    method: "PUT", token: demo,
    body: { url: "https://user:pass@example.com/", intervalMinutes: 5 },
  });
  check("monitor refuses embedded credentials", credMonitor.status === 400);
  // Probe cycle on the docs site: down opens an incident, up closes it.
  const downProbe = await call(`/api/pulse/websites/${docs.id}/uptime`, {
    method: "PUT", token: demo,
    body: {
      url: "http://127.0.0.1:4010/health-down", intervalMinutes: 5,
      notifyWebhookUrl: "http://127.0.0.1:4010/hook", probeNow: true,
    },
  });
  check("down probe opens an incident", downProbe.status === 200
    && downProbe.data.probe.up === false
    && downProbe.data.state === "down"
    && Boolean(downProbe.data.currentDownSince),
    JSON.stringify(downProbe.data.probe));
  const redirectProbe = await call(`/api/pulse/websites/${docs.id}/uptime`, {
    method: "PUT", token: demo,
    body: {
      url: "http://127.0.0.1:4010/redirect-health", intervalMinutes: 5,
      probeNow: true,
    },
  });
  check("redirect probe recovers and closes the incident",
    redirectProbe.data.probe.up === true
    && redirectProbe.data.state === "up"
    && redirectProbe.data.currentDownSince === null);
  const bigStarted = Date.now();
  const bigProbe = await call(`/api/pulse/websites/${docs.id}/uptime`, {
    method: "PUT", token: demo,
    body: { url: "http://127.0.0.1:4010/big", intervalMinutes: 5, probeNow: true },
  });
  check("probe does not drain a large body", bigProbe.data.probe.up === true
    && Date.now() - bigStarted < 4000, `${Date.now() - bigStarted}ms`);
  await call(`/api/pulse/websites/${docs.id}/uptime`, {
    method: "PUT", token: demo,
    body: {
      url: "http://127.0.0.1:4010/health", intervalMinutes: 5, enabled: false,
    },
  });

  // 2. Broken page report.
  const broken = await call(`/api/pulse/websites/${id}/broken-pages?days=30`,
    { token: demo });
  check("broken report lists seeded paths", broken.status === 200
    && broken.data.pages.length >= 3
    && broken.data.brokenViews >= 18
    && broken.data.pages[0].views >= broken.data.pages.at(-1).views,
    JSON.stringify(broken.data).slice(0, 200));
  check("broken rows carry referrers and confirmed counts",
    broken.data.pages.some((page) => page.confirmed > 0)
    && broken.data.pages.some((page) => page.referrers
      .some((ref) => ref.referrer.includes("partner-blog"))));
  const brokenShare = await call(`/api/pulse/websites/${id}/broken-pages`,
    { headers: shareHeaders });
  check("share token can read the broken report", brokenShare.status === 200);
  const confirmedBefore = broken.data.pages
    .find((page) => page.path === "/old-sale-page")?.confirmed || 0;
  const send404 = await call("/api/send", {
    method: "POST",
    headers: { "user-agent": "Mozilla/5.0 Chrome/120 Safari/537.36" },
    body: {
      type: "event",
      payload: {
        website: id, url: "https://shop.example.com/old-sale-page",
        title: "404 Not Found", hostname: "shop.example.com", status: 404,
      },
    },
  });
  check("tracker status is accepted", send404.status === 200);
  const brokenAfter = await call(`/api/pulse/websites/${id}/broken-pages?days=30`,
    { token: demo });
  check("confirmed count rises after a 404 report",
    (brokenAfter.data.pages.find((page) => page.path === "/old-sale-page")
      ?.confirmed || 0) === confirmedBefore + 1);

  // 3. Slow pages ranked by LCP.
  const vitals = await call(
    `/api/pulse/websites/${id}/vitals?days=30&minSamples=5`, { token: demo });
  check("slowest page is checkout by LCP p75", vitals.status === 200
    && vitals.data.slowPages[0].path === "/checkout"
    && vitals.data.slowPages[0].lcpP75 > 4000
    && vitals.data.slowPages[0].rating === "poor",
    JSON.stringify(vitals.data.slowPages?.[0]));
  check("slow list is ranked slowest first", vitals.data.slowPages
    .every((page, index, rows) => index === 0
      || rows[index - 1].lcpP75 >= page.lcpP75));
  const vitalsStrict = await call(
    `/api/pulse/websites/${id}/vitals?days=30&minSamples=25`, { token: demo });
  check("minimum samples filter applies",
    vitalsStrict.data.slowPages.every((page) => page.samples >= 25)
    && !vitalsStrict.data.slowPages.some((page) => page.path === "/checkout"
      && page.samples < 25));

  // 4. Campaign link builder with saved links.
  const campaignList = await call(
    `/api/pulse/websites/${id}/campaign-links`, { token: demo });
  check("seeded campaign links show matched visits",
    campaignList.data.links.length >= 2
    && campaignList.data.links.some((link) => link.visitors > 0),
    JSON.stringify(campaignList.data.links?.map((l) => l.visitors)));
  const created = await call(`/api/pulse/websites/${id}/campaign-links`, {
    method: "POST", token: demo,
    body: {
      name: "Batch two link", url: "https://shop.example.com/sale?ref=nav",
      source: "newsletter", medium: "email", campaign: "batch two",
      term: "trail shoes", content: "hero button",
    },
  });
  const createdLink = created.data.links
    .find((link) => link.id === created.data.createdId);
  check("campaign link built and saved", created.status === 200
    && createdLink.url.includes("utm_source=newsletter")
    && createdLink.url.includes("utm_campaign=batch+two")
    && createdLink.url.includes("ref=nav"),
    createdLink?.url);
  const badCampaign = await call(`/api/pulse/websites/${id}/campaign-links`, {
    method: "POST", token: demo,
    body: {
      name: "Bad", url: "javascript:alert(1)", source: "x",
      medium: "email", campaign: "y",
    },
  });
  check("campaign builder refuses a javascript address",
    badCampaign.status === 400);
  const credCampaign = await call(`/api/pulse/websites/${id}/campaign-links`, {
    method: "POST", token: demo,
    body: {
      name: "Bad", url: "https://user:pass@example.com/", source: "x",
      medium: "email", campaign: "y",
    },
  });
  check("campaign builder refuses embedded credentials",
    credCampaign.status === 400);
  const saraCampaign = await call(`/api/pulse/websites/${id}/campaign-links`, {
    method: "POST", token: sara,
    body: {
      name: "Sara", url: "https://example.com/", source: "x",
      medium: "email", campaign: "y",
    },
  });
  check("view-only member cannot save campaign links",
    saraCampaign.status === 404);
  const shareCampaign = await call(`/api/pulse/websites/${id}/campaign-links`,
    { headers: shareHeaders });
  check("share token cannot read saved campaign links",
    shareCampaign.status === 401, `got ${shareCampaign.status}`);
  const deleted = await call(
    `/api/pulse/websites/${id}/campaign-links/${created.data.createdId}`,
    { method: "DELETE", token: demo });
  check("campaign link deletes", deleted.status === 200
    && !deleted.data.links.some((link) => link.id === created.data.createdId));

  // 5. Compare two websites side by side.
  const compare = await call(
    `/api/pulse/compare-websites?days=30&a=${id}&b=${blog.id}`, { token: demo });
  check("compare returns both sites", compare.status === 200
    && compare.data.a.name === "Northwind Store"
    && compare.data.b.name === "Field Notes"
    && compare.data.a.pageviews > 0 && compare.data.b.pageviews > 0
    && compare.data.a.series.length === 30
    && compare.data.a.topPages.length > 0,
    JSON.stringify(compare.data).slice(0, 200));
  const compareViewer = await call(
    `/api/pulse/compare-websites?days=30&a=${id}&b=${blog.id}`,
    { token: viewer });
  check("viewer cannot compare sites they cannot see",
    compareViewer.status === 400 || compareViewer.status === 404,
    `got ${compareViewer.status}`);
  const compareAnon = await call("/api/pulse/compare-websites");
  check("compare needs sign-in", compareAnon.status === 401);

  // 6. Scheduled monthly PDF report.
  const monthly = await call(`/api/pulse/websites/${id}/reports`, {
    method: "POST", token: demo,
    body: {
      name: "Batch monthly report", frequency: "monthly",
      sendDayOfMonth: 1, sendHour: 9, timezone: "Asia/Kolkata",
      channel: "email", channelTarget: "demo@example.com",
    },
  });
  check("monthly PDF schedule created", monthly.status === 200
    && monthly.data.format === "pdf"
    && monthly.data.sendDayOfMonth === 1,
    JSON.stringify(monthly.data));
  const nextParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata", day: "numeric", hour: "numeric", hourCycle: "h23",
  }).formatToParts(new Date(monthly.data.nextSendAt));
  check("next monthly send is day 1 at 09:00 in its timezone",
    Number(nextParts.find((p) => p.type === "day")?.value) === 1
    && Number(nextParts.find((p) => p.type === "hour")?.value) === 9);
  const day31 = await call(`/api/pulse/websites/${id}/reports`, {
    method: "POST", token: demo,
    body: {
      name: "Batch day 31", frequency: "monthly", sendDayOfMonth: 31,
      sendHour: 9, timezone: "UTC",
      channel: "email", channelTarget: "demo@example.com",
    },
  });
  check("day 31 schedule has a real next send", day31.status === 200
    && Boolean(day31.data.nextSendAt)
    && !Number.isNaN(new Date(day31.data.nextSendAt).getTime()));
  await call(`/api/pulse/websites/${id}/reports`, {
    method: "DELETE", token: demo, body: { id: day31.data.id },
  });
  const pdfWebhook = await call(`/api/pulse/websites/${id}/reports`, {
    method: "POST", token: demo,
    body: {
      name: "Monthly webhook", frequency: "monthly",
      channel: "webhook", channelTarget: "http://127.0.0.1:4010/hook",
    },
  });
  check("monthly PDF refuses a non-email channel", pdfWebhook.status === 400);
  const preview = await call(
    `/api/pulse/websites/${id}/reports/${monthly.data.id}/preview`,
    { token: demo });
  check("monthly preview is branded with the site name",
    preview.status === 200
    && preview.data.subject.includes("Northwind Store")
    && preview.data.text.includes("last 30 days")
    && preview.data.format === "pdf",
    preview.data.subject);
  const pdfRes = await fetch(
    `${base}/api/pulse/websites/${id}/reports/${monthly.data.id}/pdf`,
    { headers: { authorization: `Bearer ${demo}` } });
  const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
  check("PDF downloads as a real PDF branded with the site name",
    pdfRes.status === 200
    && pdfRes.headers.get("content-type") === "application/pdf"
    && pdfBytes.subarray(0, 5).toString() === "%PDF-"
    && pdfBytes.includes("Northwind Store")
    && pdfBytes.includes("Monthly report"),
    `${pdfRes.status} ${pdfBytes.length} bytes`);
  const pdfSara = await call(
    `/api/pulse/websites/${id}/reports/${monthly.data.id}/pdf`, { token: sara });
  check("view-only member cannot download the PDF", pdfSara.status === 404);
  const pdfShare = await call(
    `/api/pulse/websites/${id}/reports/${monthly.data.id}/pdf`,
    { headers: shareHeaders });
  check("share token cannot download the PDF", pdfShare.status === 401,
    `got ${pdfShare.status}`);
  const emailsBefore = sinks.state.emails.length;
  const sendNow = await call(
    `/api/pulse/websites/${id}/reports/${monthly.data.id}/send`,
    { method: "POST", token: demo });
  const email = sinks.state.emails.at(-1) || "";
  const pdfPart = email.split("application/pdf")[1] || "";
  const base64 = (pdfPart.split("\r\n\r\n")[1] || "")
    .split("\r\n--")[0].replace(/[^A-Za-z0-9+/=]/g, "");
  check("monthly report emails with the PDF attached",
    sendNow.status === 200 && sendNow.data.delivered === true
    && sinks.state.emails.length === emailsBefore + 1
    && email.includes("Northwind Store monthly report")
    && email.includes("application/pdf")
    && Buffer.from(base64, "base64").subarray(0, 5).toString() === "%PDF-",
    JSON.stringify(sendNow.data));
  const logsBeforeCron = (await call(`/api/pulse/websites/${id}/reports`,
    { token: demo })).data.logs
    .filter((log) => log.scheduleId === monthly.data.id).length;
  await call("/api/pulse/cron/reports", {
    method: "POST", headers: { "x-cron-secret": cronSecret },
  });
  const logsAfterCron = (await call(`/api/pulse/websites/${id}/reports`,
    { token: demo })).data.logs
    .filter((log) => log.scheduleId === monthly.data.id).length;
  check("monthly schedule does not refire on cron after sending",
    logsAfterCron === logsBeforeCron,
    `${logsBeforeCron} -> ${logsAfterCron}`);
  await call(`/api/pulse/websites/${id}/reports`, {
    method: "DELETE", token: demo, body: { id: monthly.data.id },
  });

  // 7. Bot traffic filter toggle.
  const botState = await call(`/api/pulse/websites/${id}/bot-filter`,
    { token: demo });
  check("bot filter is on with seeded bot share", botState.status === 200
    && botState.data.filterBots === true
    && botState.data.botPageviews30d >= 24
    && botState.data.botSharePct > 0,
    JSON.stringify(botState.data));
  const statsFiltered = await call(`/api/websites/${id}/stats`, { token: demo });
  const botOff = await call(`/api/pulse/websites/${id}/bot-filter`, {
    method: "PUT", token: demo, body: { filterBots: false },
  });
  const statsUnfiltered = await call(`/api/websites/${id}/stats`, { token: demo });
  check("turning the filter off counts past bot visits",
    botOff.data.filterBots === false
    && statsUnfiltered.data.pageviews.value
      >= statsFiltered.data.pageviews.value + 20,
    `${statsFiltered.data.pageviews.value} -> ${statsUnfiltered.data.pageviews.value}`);
  const botOn = await call(`/api/pulse/websites/${id}/bot-filter`, {
    method: "PUT", token: demo, body: { filterBots: true },
  });
  const statsRefiltered = await call(`/api/websites/${id}/stats`, { token: demo });
  check("turning the filter back on removes them again",
    botOn.data.filterBots === true
    && statsRefiltered.data.pageviews.value === statsFiltered.data.pageviews.value);
  const saraBot = await call(`/api/pulse/websites/${id}/bot-filter`, {
    method: "PUT", token: sara, body: { filterBots: false },
  });
  check("view-only member cannot change the bot filter", saraBot.status === 404);
  const shareBot = await call(`/api/pulse/websites/${id}/bot-filter`,
    { headers: shareHeaders });
  check("share token cannot read the bot filter", shareBot.status === 401);
  const botBefore = (await call(`/api/pulse/websites/${id}/bot-filter`,
    { token: demo })).data.botPageviews30d;
  await call("/api/send", {
    method: "POST",
    headers: { "user-agent": "TestBot/1.0 crawler" },
    body: {
      type: "event",
      payload: {
        website: id, url: "https://shop.example.com/",
        title: "Northwind Store", hostname: "shop.example.com",
      },
    },
  });
  const botAfter = (await call(`/api/pulse/websites/${id}/bot-filter`,
    { token: demo })).data;
  const statsAfterBot = await call(`/api/websites/${id}/stats`, { token: demo });
  check("new bot visit is recorded, flagged and filtered",
    botAfter.botPageviews30d === botBefore + 1
    && statsAfterBot.data.pageviews.value === statsFiltered.data.pageviews.value,
    `${botBefore} -> ${botAfter.botPageviews30d}`);

  // 8. Annotation from deploy webhook.
  const noToken = await call(`/api/pulse/websites/${id}/deploy-annotation`, {
    method: "POST", body: { note: "Deploy", version: "9.9.9" },
  });
  check("deploy post without a token is refused", noToken.status === 401);
  const wrongToken = await call(`/api/pulse/websites/${id}/deploy-annotation`, {
    method: "POST", token: "pulse-deploy-wrong",
    body: { note: "Deploy", version: "9.9.9" },
  });
  check("deploy post with a wrong token is refused", wrongToken.status === 401);
  const shareAsDeploy = await call(
    `/api/pulse/websites/${id}/deploy-annotation`, {
      method: "POST", token: exchange.data.token,
      body: { note: "Deploy", version: "9.9.9" },
    });
  check("share token is not a deploy token", shareAsDeploy.status === 401);
  const saraIssue = await call(`/api/pulse/websites/${id}/deploy-token`, {
    method: "POST", token: sara,
  });
  check("view-only member cannot issue a deploy token",
    saraIssue.status === 404);
  const issued = await call(`/api/pulse/websites/${id}/deploy-token`, {
    method: "POST", token: demo,
  });
  check("deploy token issued once", issued.status === 200
    && issued.data.token.startsWith("pulse-deploy-")
    && issued.data.configured === true);
  const deployToken = issued.data.token;
  const stateAfterIssue = await call(`/api/pulse/websites/${id}/deploy-token`,
    { token: demo });
  check("token is not shown again", stateAfterIssue.data.configured === true
    && !JSON.stringify(stateAfterIssue.data).includes(deployToken));
  const deployPost = await call(`/api/pulse/websites/${id}/deploy-annotation`, {
    method: "POST", token: deployToken,
    headers: { "idempotency-key": "batch2-deploy-1.4.1" },
    body: { note: "Deploy", version: "1.4.1" },
  });
  check("deploy post adds a chart marker", deployPost.status === 200
    && deployPost.data.annotation.note.includes("1.4.1")
    && deployPost.data.annotation.source === "deploy",
    JSON.stringify(deployPost.data));
  const deployRetry = await call(`/api/pulse/websites/${id}/deploy-annotation`, {
    method: "POST", token: deployToken,
    headers: { "idempotency-key": "batch2-deploy-1.4.1" },
    body: { note: "Deploy", version: "1.4.1" },
  });
  check("deploy retry with the same key does not duplicate",
    deployRetry.data.duplicate === true
    && deployRetry.data.annotation.id === deployPost.data.annotation.id);
  const annotations = await call(`/api/websites/${id}/annotations`,
    { token: demo });
  check("deploy marker is on the annotation list",
    annotations.data.some((row) => row.id === deployPost.data.annotation.id));
  const futureDeploy = await call(
    `/api/pulse/websites/${id}/deploy-annotation`, {
      method: "POST", token: deployToken,
      body: {
        note: "Deploy", version: "2.0.0",
        date: new Date(Date.now() + 30 * 86400000).toISOString(),
      },
    });
  check("deploy date far in the future is refused",
    futureDeploy.status === 400);
  const rotated = await call(`/api/pulse/websites/${id}/deploy-token`, {
    method: "POST", token: demo,
  });
  const oldTokenPost = await call(
    `/api/pulse/websites/${id}/deploy-annotation`, {
      method: "POST", token: deployToken,
      body: { note: "Deploy", version: "1.4.2" },
    });
  check("rotated-out token stops working", oldTokenPost.status === 401);
  const newTokenPost = await call(
    `/api/pulse/websites/${id}/deploy-annotation`, {
      method: "POST", token: rotated.data.token,
      headers: { "idempotency-key": "batch2-deploy-1.4.2" },
      body: { note: "Deploy", version: "1.4.2" },
    });
  check("rotated token works", newTokenPost.status === 200);
  // Leave the token configured for the screenshots; revoke is proven on
  // the blog site so the store screen still shows a live setup.
  const blogIssued = await call(`/api/pulse/websites/${blog.id}/deploy-token`, {
    method: "POST", token: demo,
  });
  await call(`/api/pulse/websites/${blog.id}/deploy-token`, {
    method: "DELETE", token: demo,
  });
  const revokedPost = await call(
    `/api/pulse/websites/${blog.id}/deploy-annotation`, {
      method: "POST", token: blogIssued.data.token,
      body: { note: "Deploy", version: "0.1.0" },
    });
  check("revoked token is refused", revokedPost.status === 401);

  // Issue hunt: hostile site name in the PDF, deploy rate limit.
  const hostile = await call("/api/websites", {
    method: "POST", token: demo,
    body: { name: "../../Evil ) Tj ET (Site", domain: "evil.example.com" },
  });
  if (hostile.data.id) {
    const hostileSchedule = await call(
      `/api/pulse/websites/${hostile.data.id}/reports`, {
        method: "POST", token: demo,
        body: {
          name: "Hostile monthly", frequency: "monthly",
          channel: "email", channelTarget: "demo@example.com",
        },
      });
    const hostilePdf = await fetch(
      `${base}/api/pulse/websites/${hostile.data.id}/reports/${hostileSchedule.data.id}/pdf`,
      { headers: { authorization: `Bearer ${demo}` } });
    const hostileBytes = Buffer.from(await hostilePdf.arrayBuffer());
    check("hostile site name cannot break the PDF stream",
      hostilePdf.status === 200
      && hostileBytes.subarray(0, 5).toString() === "%PDF-"
      && hostileBytes.includes("Evil \\) Tj ET \\(Site")
      && !String(hostilePdf.headers.get("content-disposition"))
        .includes(".."),
      String(hostilePdf.headers.get("content-disposition")));
    await call(`/api/websites/${hostile.data.id}`,
      { method: "DELETE", token: demo });
  } else {
    check("hostile site name cannot break the PDF stream", false,
      JSON.stringify(hostile.data));
  }
  const blogReissued = await call(`/api/pulse/websites/${blog.id}/deploy-token`, {
    method: "POST", token: demo,
  });
  for (let i = 0; i < 20; i++) {
    await call(`/api/pulse/websites/${blog.id}/deploy-annotation`, {
      method: "POST", token: "pulse-deploy-guess",
      body: { note: "Deploy" },
    });
  }
  const lockedPost = await call(
    `/api/pulse/websites/${blog.id}/deploy-annotation`, {
      method: "POST", token: blogReissued.data.token,
      body: { note: "Deploy", version: "0.2.0" },
    });
  check("correct deploy token still works after guessing attempts",
    lockedPost.status === 200, JSON.stringify(lockedPost.data));
  const guessAfterLock = await call(
    `/api/pulse/websites/${blog.id}/deploy-annotation`, {
      method: "POST", token: "pulse-deploy-guess",
      body: { note: "Deploy" },
    });
  // The successful post cleared the counter, so guess again to the limit.
  for (let i = 0; i < 20; i++) {
    await call(`/api/pulse/websites/${blog.id}/deploy-annotation`, {
      method: "POST", token: "pulse-deploy-guess",
      body: { note: "Deploy" },
    });
  }
  const throttledGuess = await call(
    `/api/pulse/websites/${blog.id}/deploy-annotation`, {
      method: "POST", token: "pulse-deploy-guess",
      body: { note: "Deploy" },
    });
  check("repeated wrong deploy tokens are throttled",
    guessAfterLock.status === 401
    && throttledGuess.status === 401
    && throttledGuess.data.error.message.includes("Too many"));
  await call(`/api/pulse/websites/${blog.id}/deploy-token`, {
    method: "DELETE", token: demo,
  });

  await call(`/api/share/id/${share.data.id}`, { method: "DELETE", token: demo });
} finally {
  sinks.close();
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log(`failures: ${failures.join("; ")}`);
  process.exit(1);
}
