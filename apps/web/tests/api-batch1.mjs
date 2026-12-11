// Batch one API checks against a running Pulse with seeded demo data:
// alert cooldown, weekly email digest, anomaly note, share expiry,
// warehouse export to S3 and BigQuery sinks, goal value and revenue.
// Usage: node tests/api-batch1.mjs
// Server needs PULSE_ALLOW_LOCAL_SINKS=true, CRON_SECRET set, and
// PULSE_BIGQUERY_TOKEN_URL / PULSE_BIGQUERY_UPLOAD_BASE /
// PULSE_BIGQUERY_API_BASE pointing at the sink on port 4010.
import { createHash, createHmac, generateKeyPairSync, verify } from "crypto";
import { startSinks } from "./sinks.mjs";

const base = process.env.PULSE_BASE || "http://127.0.0.1:3000";
const sink = "http://127.0.0.1:4010/hook";
const cronSecret = process.env.CRON_SECRET || "pulse-local-cron-secret";
let passed = 0;
const failures = [];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
  return { status: res.status, data, text };
}

async function login(username, password) {
  const result = await call("/api/auth/login", { method: "POST", body: { username, password } });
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
  check("seeded store present", Boolean(store));
  const id = store.id;

  // 1. Alert cooldown.
  const rule = await call(`/api/pulse/websites/${id}/alerts`, {
    method: "POST", token: demo,
    body: {
      name: "Batch cooldown probe", metric: "pageviews", condition: "above",
      threshold: 0, windowHours: 24, cooldownMinutes: 1440,
      channel: "webhook", channelTarget: sink,
    },
  });
  check("alert created with cooldown", rule.status === 200 && rule.data.cooldownMinutes === 1440,
    JSON.stringify(rule.data));
  const ruleId = rule.data.id;
  const deliveriesBefore = sinks.state.deliveries.length;
  const cron1 = await call("/api/pulse/cron/alerts", {
    method: "POST", headers: { "x-cron-secret": cronSecret },
  });
  const first = cron1.data.results?.find((r) => r.ruleId === ruleId);
  check("alert fires first time", cron1.status === 200 && first?.fired === true
    && first?.delivered === true, JSON.stringify(first));
  const deliveriesAfterFirst = sinks.state.deliveries.length;
  check("delivery reached the sink", deliveriesAfterFirst > deliveriesBefore);
  const cron2 = await call("/api/pulse/cron/alerts", {
    method: "POST", headers: { "x-cron-secret": cronSecret },
  });
  const second = cron2.data.results?.find((r) => r.ruleId === ruleId);
  check("alert held by cooldown on re-check", second?.fired === false
    && second?.conditionMet === true && second?.suppressed === true
    && second?.deliveryStatus === "cooldown" && Boolean(second?.cooldownUntil),
    JSON.stringify(second));
  check("no second delivery while cooling down",
    sinks.state.deliveries.length === deliveriesAfterFirst,
    `${deliveriesAfterFirst} -> ${sinks.state.deliveries.length}`);
  const alertsList = await call(`/api/pulse/websites/${id}/alerts`, { token: demo });
  const listed = alertsList.data.rules.find((r) => r.id === ruleId);
  check("rule shows quiet-until", Boolean(listed?.cooldownUntil));
  check("history logs the held check", alertsList.data.logs.some(
    (log) => log.ruleId === ruleId && log.deliveryStatus === "cooldown"));
  const badCooldown = await call(`/api/pulse/websites/${id}/alerts`, {
    method: "PUT", token: demo, body: { id: ruleId, cooldownMinutes: 999999 },
  });
  check("oversized cooldown refused", badCooldown.status === 400);
  const saraAlerts = await call(`/api/pulse/websites/${id}/alerts`, { token: sara });
  check("alerts need update rights", saraAlerts.status === 404);
  // Racing checks: a fresh rule, two cron calls at once, one delivery.
  const raceRule = await call(`/api/pulse/websites/${id}/alerts`, {
    method: "POST", token: demo,
    body: {
      name: "Batch race probe", metric: "pageviews", condition: "above",
      threshold: 0, windowHours: 24, cooldownMinutes: 1440,
      channel: "webhook", channelTarget: sink,
    },
  });
  await Promise.all([
    call("/api/pulse/cron/alerts", { method: "POST", headers: { "x-cron-secret": cronSecret } }),
    call("/api/pulse/cron/alerts", { method: "POST", headers: { "x-cron-secret": cronSecret } }),
  ]);
  const raceDeliveries = sinks.state.deliveries
    .filter((d) => d.body.includes("Batch race probe")).length;
  check("racing checks send once", raceDeliveries === 1, `got ${raceDeliveries}`);
  await call(`/api/pulse/websites/${id}/alerts/${ruleId}`, { method: "DELETE", token: demo });
  await call(`/api/pulse/websites/${id}/alerts/${raceRule.data.id}`, { method: "DELETE", token: demo });

  // 2. Weekly email digest per website.
  const digest = await call(`/api/pulse/websites/${id}/reports`, {
    method: "POST", token: demo,
    body: {
      name: "Batch weekly digest", frequency: "weekly",
      sendWeekday: 1, sendHour: 9, timezone: "Asia/Kolkata",
      channel: "email", channelTarget: "demo@example.com",
    },
  });
  check("weekly digest created", digest.status === 200, JSON.stringify(digest.data));
  const nextParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata", weekday: "short", hour: "numeric", hourCycle: "h23",
  }).formatToParts(new Date(digest.data.nextSendAt));
  const nextWeekday = nextParts.find((p) => p.type === "weekday")?.value;
  const nextHour = Number(nextParts.find((p) => p.type === "hour")?.value);
  check("next send is Monday 09:00 in its timezone",
    nextWeekday === "Mon" && nextHour === 9, `${nextWeekday} ${nextHour}`);
  const preview = await call(
    `/api/pulse/websites/${id}/reports/${digest.data.id}/preview`, { token: demo });
  check("digest preview has goals and revenue lines", preview.status === 200
    && preview.data.text.includes("Goals:")
    && preview.data.text.includes("Revenue:")
    && preview.data.text.includes("last 7 days"), preview.data.text || "");
  const previewSara = await call(
    `/api/pulse/websites/${id}/reports/${digest.data.id}/preview`, { token: sara });
  check("digest preview needs update rights", previewSara.status === 404);
  const emailsBefore = sinks.state.emails.length;
  const sendNow = await call(
    `/api/pulse/websites/${id}/reports/${digest.data.id}/send`,
    { method: "POST", token: demo });
  check("weekly digest sends by email", sendNow.status === 200
    && sendNow.data.delivered === true, JSON.stringify(sendNow.data));
  check("email reached the SMTP sink with the digest subject",
    sinks.state.emails.length === emailsBefore + 1
    && sinks.state.emails.at(-1).includes("Pulse digest: Batch weekly digest"));
  const paused = await call(`/api/pulse/websites/${id}/reports`, {
    method: "PUT", token: demo, body: { id: digest.data.id, enabled: false },
  });
  check("digest pauses with no next send", paused.status === 200
    && paused.data.enabled === false && paused.data.nextSendAt === null);
  const badZone = await call(`/api/pulse/websites/${id}/reports`, {
    method: "POST", token: demo,
    body: {
      name: "Bad zone", frequency: "weekly", timezone: "Mars/Olympus",
      channel: "email", channelTarget: "demo@example.com",
    },
  });
  check("unknown timezone refused", badZone.status === 400);
  await call(`/api/pulse/websites/${id}/reports`, {
    method: "DELETE", token: demo, body: { id: digest.data.id },
  });
  // A digest whose slot already passed today does not fire on creation;
  // it waits for next week. Send now is the immediate path.
  const nowUtc = new Date();
  const pastSlot = await call(`/api/pulse/websites/${id}/reports`, {
    method: "POST", token: demo,
    body: {
      name: "Batch past slot digest", frequency: "weekly",
      sendWeekday: nowUtc.getUTCDay(), sendHour: 0, timezone: "UTC",
      channel: "email", channelTarget: "demo@example.com",
    },
  });
  const emailsBeforeCron = sinks.state.emails.length;
  await call("/api/pulse/cron/reports", {
    method: "POST", headers: { "x-cron-secret": cronSecret },
  });
  const pastSlotLogs = await call(`/api/pulse/websites/${id}/reports`, { token: demo });
  check("digest does not fire on creation after its slot",
    !pastSlotLogs.data.logs.some((log) => log.scheduleId === pastSlot.data.id)
    && sinks.state.emails.length === emailsBeforeCron);
  await call(`/api/pulse/websites/${id}/reports`, {
    method: "DELETE", token: demo, body: { id: pastSlot.data.id },
  });

  // 3. Anomaly note.
  const anomaly = await call(`/api/pulse/websites/${id}/anomaly`, { token: demo });
  check("anomaly note is one plain line", anomaly.status === 200
    && typeof anomaly.data.note === "string"
    && !anomaly.data.note.includes("\n")
    && ["spike", "drop", "normal", "low-data"].includes(anomaly.data.status),
    JSON.stringify(anomaly.data));
  const anomalyAnon = await call(`/api/pulse/websites/${id}/anomaly`);
  check("anomaly needs sign-in or a share link", anomalyAnon.status === 401);

  // 4. Public share link with expiry.
  const pastShare = await call(`/api/websites/${id}/shares`, {
    method: "POST", token: demo,
    body: { name: "Past", expiresAt: new Date(Date.now() - 60000).toISOString() },
  });
  check("share expiry in the past refused", pastShare.status === 400);
  const shortShare = await call(`/api/websites/${id}/shares`, {
    method: "POST", token: demo,
    body: {
      name: "Batch short share",
      expiresAt: new Date(Date.now() + 2500).toISOString(),
    },
  });
  check("expiring share created", shortShare.status === 200
    && Boolean(shortShare.data.expiresAt) && shortShare.data.expired === false,
    JSON.stringify(shortShare.data));
  const exchange = await call("/api/share", {
    method: "POST", body: { slug: shortShare.data.slug },
  });
  check("share slug exchanges before expiry", exchange.status === 200
    && Boolean(exchange.data.token));
  const shareHeaders = {
    "x-pulse-share-token": exchange.data.token,
    "x-pulse-share-context": shortShare.data.slug,
  };
  const shareStats = await call(`/api/websites/${id}/stats`, { headers: shareHeaders });
  check("share token reads stats before expiry", shareStats.status === 200);
  const shareAnomaly = await call(`/api/pulse/websites/${id}/anomaly`, { headers: shareHeaders });
  check("share token reads the anomaly note", shareAnomaly.status === 200);
  await sleep(2800);
  const exchangeAfter = await call("/api/share", {
    method: "POST", body: { slug: shortShare.data.slug },
  });
  check("expired share slug refused with 410", exchangeAfter.status === 410,
    `got ${exchangeAfter.status}`);
  const slugAfter = await call(`/api/share/${shortShare.data.slug}`);
  check("expired share resolve refused with 410", slugAfter.status === 410);
  const statsAfter = await call(`/api/websites/${id}/stats`, { headers: shareHeaders });
  check("already-issued token dies at expiry", statsAfter.status === 401,
    `got ${statsAfter.status}`);
  const viewerShare = await call(`/api/websites/${id}/shares`, {
    method: "POST", token: viewer, body: { name: "Viewer share" },
  });
  check("viewer cannot create share links", viewerShare.status === 404);
  await call(`/api/share/id/${shortShare.data.id}`, { method: "DELETE", token: demo });
  // Shortening a live link kills tokens already handed out.
  const liveShare = await call(`/api/websites/${id}/shares`, {
    method: "POST", token: demo, body: { name: "Batch live share" },
  });
  const liveExchange = await call("/api/share", {
    method: "POST", body: { slug: liveShare.data.slug },
  });
  const liveHeaders = {
    "x-pulse-share-token": liveExchange.data.token,
    "x-pulse-share-context": liveShare.data.slug,
  };
  const shorten = await call(`/api/share/id/${liveShare.data.id}`, {
    method: "POST", token: demo,
    body: { expiresAt: new Date(Date.now() + 1500).toISOString() },
  });
  check("share expiry can be set on a live link", shorten.status === 200
    && Boolean(shorten.data.expiresAt));
  await sleep(1800);
  const liveAfter = await call(`/api/websites/${id}/stats`, { headers: liveHeaders });
  check("shortened expiry kills the handed-out token", liveAfter.status === 401);
  await call(`/api/share/id/${liveShare.data.id}`, { method: "DELETE", token: demo });

  // 5. Warehouse export.
  const badS3 = await call(`/api/pulse/websites/${id}/exports`, {
    method: "POST", token: demo,
    body: {
      name: "Incomplete S3", destination: "s3", format: "ndjson",
      config: { bucket: "batch-bucket" },
    },
  });
  check("incomplete S3 config refused at save", badS3.status === 400);
  const s3Job = await call(`/api/pulse/websites/${id}/exports`, {
    method: "POST", token: demo,
    body: {
      name: "Batch S3 export", destination: "s3", format: "ndjson",
      config: {
        bucket: "batch-bucket", region: "us-east-1",
        endpoint: "http://127.0.0.1:4010",
        accessKeyId: "batch-access-key", secretAccessKey: "batch-secret-key",
        prefix: "northwind", lookbackDays: 30, scheduleHours: 0,
      },
    },
  });
  check("S3 job created with masked secret", s3Job.status === 200
    && !JSON.stringify(s3Job.data).includes("batch-secret-key")
    && !JSON.stringify(s3Job.data).includes("batch-access-key"),
    JSON.stringify(s3Job.data));
  const s3Run = await call(
    `/api/pulse/websites/${id}/exports/${s3Job.data.id}/run`,
    { method: "POST", token: demo });
  check("S3 export uploads", s3Run.status === 200 && s3Run.data.status === "uploaded"
    && s3Run.data.rowsExported > 0
    && s3Run.data.fileName.startsWith("s3://batch-bucket/northwind/"),
    JSON.stringify(s3Run.data));
  const put = sinks.state.s3Puts.at(-1);
  check("sink received the file at the prefixed key",
    put?.path.startsWith("/batch-bucket/northwind/batch-s3-export-")
    && put.body.includes('"event_type"') && put.body.includes('"revenue_amount"'));
  // Verify the SigV4 signature the way storage would.
  const auth = put.headers.authorization || "";
  const signedHeaders = auth.match(/SignedHeaders=([^,]+)/)?.[1] || "";
  const signature = auth.match(/Signature=([0-9a-f]+)/)?.[1] || "";
  const amzDate = put.headers["x-amz-date"];
  const canonicalHeaders = signedHeaders.split(";")
    .map((name) => `${name}:${String(put.headers[name]).trim()}\n`).join("");
  const payloadHash = createHash("sha256").update(put.body).digest("hex");
  const canonicalRequest = ["PUT", put.path, "", canonicalHeaders, signedHeaders, payloadHash].join("\n");
  const scope = `${amzDate.slice(0, 8)}/us-east-1/s3/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope,
    createHash("sha256").update(canonicalRequest).digest("hex")].join("\n");
  const hmac = (key, value) => createHmac("sha256", key).update(value).digest();
  const signingKey = hmac(hmac(hmac(hmac("AWS4batch-secret-key", amzDate.slice(0, 8)),
    "us-east-1"), "s3"), "aws4_request");
  const expected = createHmac("sha256", signingKey).update(stringToSign).digest("hex");
  check("S3 upload signature verifies", signature === expected);
  // Editing with the masked secret placeholder keeps the stored secret.
  const maskedEdit = await call(`/api/pulse/websites/${id}/exports/${s3Job.data.id}`, {
    method: "PUT", token: demo,
    body: {
      config: {
        bucket: "batch-bucket", region: "us-east-1",
        endpoint: "http://127.0.0.1:4010",
        accessKeyId: "••••••••", secretAccessKey: "••••••••",
        prefix: "northwind", lookbackDays: 30, scheduleHours: 0,
      },
    },
  });
  const s3RunAfterEdit = await call(
    `/api/pulse/websites/${id}/exports/${s3Job.data.id}/run`,
    { method: "POST", token: demo });
  check("masked secret edit keeps the stored secret",
    maskedEdit.status === 200 && s3RunAfterEdit.data.status === "uploaded",
    JSON.stringify(s3RunAfterEdit.data));
  const saraExports = await call(`/api/pulse/websites/${id}/exports`, { token: sara });
  check("exports need update rights", saraExports.status === 404);
  const shareExports = await call(`/api/pulse/websites/${id}/exports`, { headers: shareHeaders });
  check("share token cannot reach exports", shareExports.status === 401
    || shareExports.status === 404, `got ${shareExports.status}`);

  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const bqJob = await call(`/api/pulse/websites/${id}/exports`, {
    method: "POST", token: demo,
    body: {
      name: "Batch BigQuery export", destination: "bigquery", format: "ndjson",
      config: {
        projectId: "sink-project", dataset: "analytics", table: "pulse_events",
        serviceAccountEmail: "pulse@sink-project.iam.gserviceaccount.com",
        privateKey: privateKey.export({ type: "pkcs8", format: "pem" }),
        lookbackDays: 7,
      },
    },
  });
  check("BigQuery job created with masked key", bqJob.status === 200
    && !JSON.stringify(bqJob.data).includes("PRIVATE KEY"),
    JSON.stringify(bqJob.data).slice(0, 200));
  const bqRun = await call(
    `/api/pulse/websites/${id}/exports/${bqJob.data.id}/run`,
    { method: "POST", token: demo });
  check("BigQuery export loads", bqRun.status === 200 && bqRun.data.status === "loaded"
    && bqRun.data.fileName === "sink-project.analytics.pulse_events",
    JSON.stringify(bqRun.data));
  const tokenRequest = sinks.state.bigQuery.tokenRequests.at(-1);
  const assertion = new URLSearchParams(tokenRequest.body).get("assertion") || "";
  const [jwtHeader, jwtClaims, jwtSignature] = assertion.split(".");
  const claims = JSON.parse(Buffer.from(jwtClaims, "base64url").toString());
  check("service account assertion is signed and scoped",
    claims.iss === "pulse@sink-project.iam.gserviceaccount.com"
    && claims.scope.includes("bigquery")
    && verify("RSA-SHA256", Buffer.from(`${jwtHeader}.${jwtClaims}`),
      publicKey, Buffer.from(jwtSignature, "base64url")));
  const upload = sinks.state.bigQuery.uploads.at(-1);
  check("load job carries destination, schema and rows",
    upload.body.includes('"datasetId":"analytics"')
    && upload.body.includes('"tableId":"pulse_events"')
    && upload.body.includes('"revenue_amount"')
    && upload.headers.authorization === "Bearer sink-access-token"
    && sinks.state.bigQuery.polls >= 1);

  const localJob = await call(`/api/pulse/websites/${id}/exports`, {
    method: "POST", token: demo,
    body: {
      name: "Batch local export", destination: "local", format: "csv",
      config: { lookbackDays: 30, scheduleHours: 24 },
    },
  });
  const localRun = await call(
    `/api/pulse/websites/${id}/exports/${localJob.data.id}/run`,
    { method: "POST", token: demo });
  check("local export writes", localRun.status === 200
    && localRun.data.status === "written" && localRun.data.rowsExported > 0);
  const download = await fetch(
    `${base}/api/pulse/websites/${id}/exports/${localJob.data.id}/download`
    + `?file=${encodeURIComponent(localRun.data.fileName)}`,
    { headers: { authorization: `Bearer ${demo}` } });
  const downloadText = await download.text();
  check("local export downloads", download.status === 200
    && downloadText.startsWith("created_at,event_type"));
  const traversal = await call(
    `/api/pulse/websites/${id}/exports/${localJob.data.id}/download?file=${encodeURIComponent("../../.env")}`,
    { token: demo });
  check("download path traversal refused", traversal.status === 404);
  const viewerDownload = await call(
    `/api/pulse/websites/${id}/exports/${localJob.data.id}/download`, { token: viewer });
  check("viewer cannot download exports", viewerDownload.status === 404);
  const cronExports1 = await call("/api/pulse/cron/exports", {
    method: "POST", headers: { "x-cron-secret": cronSecret },
  });
  check("cron exports runs without error", cronExports1.status === 200);
  const refuseJob = await call(`/api/pulse/websites/${id}/exports`, {
    method: "POST", token: demo,
    body: {
      name: "Batch refused export", destination: "s3", format: "ndjson",
      config: {
        bucket: "refuse-bucket", region: "us-east-1",
        endpoint: "http://127.0.0.1:4010",
        accessKeyId: "batch-access-key", secretAccessKey: "batch-secret-key",
      },
    },
  });
  const refuseRun = await call(
    `/api/pulse/websites/${id}/exports/${refuseJob.data.id}/run`,
    { method: "POST", token: demo });
  check("refused upload logs a plain error without the secret",
    refuseRun.data.status === "failed"
    && refuseRun.data.error.includes("AccessDenied")
    && !refuseRun.data.error.includes("batch-secret-key"),
    JSON.stringify(refuseRun.data));
  for (const job of [s3Job, bqJob, localJob, refuseJob]) {
    await call(`/api/pulse/websites/${id}/exports/${job.data.id}`,
      { method: "DELETE", token: demo });
  }

  // 6. Goal value tied to revenue.
  const goals = await call(`/api/websites/${id}/goals/stats`, { token: demo });
  const purchase = goals.data.find((goal) => goal.name === "Completed purchase");
  check("seeded goal value is conversions times its amount", Boolean(purchase)
    && purchase.revenue.valuePerConversion === 49
    && purchase.revenue.goalValue === Math.round(purchase.conversions * 49 * 100) / 100,
    JSON.stringify(purchase?.revenue));
  check("tracked revenue from converting visitors is real",
    purchase.revenue.tracked > 0 && purchase.revenue.direct > 0,
    JSON.stringify(purchase.revenue));
  const badGoal = await call(`/api/websites/${id}/goals`, {
    method: "POST", token: demo,
    body: {
      name: "Bad value", parameters: {
        actionType: "event", value: "purchase", valueAmount: -5, currency: "USD",
      },
    },
  });
  check("negative goal value refused", badGoal.status === 400);
  const newGoal = await call(`/api/websites/${id}/goals`, {
    method: "POST", token: demo,
    body: {
      name: "Batch valued goal", parameters: {
        actionType: "event", value: "newsletter-signup",
        valueAmount: 10, currency: "usd",
      },
    },
  });
  check("goal with value created, currency normalised", newGoal.status === 200
    && newGoal.data.parameters.currency === "USD", JSON.stringify(newGoal.data));
  const newGoalStats = await call(
    `/api/websites/${id}/goals/${newGoal.data.id}/stats`, { token: demo });
  check("goal stats carry value per visitor",
    newGoalStats.data.revenue.goalValue
      === Math.round(newGoalStats.data.conversions * 10 * 100) / 100
    && typeof newGoalStats.data.revenue.valuePerVisitor === "number",
    JSON.stringify(newGoalStats.data.revenue));
  await call(`/api/websites/${id}/goals/${newGoal.data.id}`,
    { method: "DELETE", token: demo });
} finally {
  sinks.close();
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log(`failures: ${failures.join("; ")}`);
  process.exit(1);
}
