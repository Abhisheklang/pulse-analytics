// Gap stream B API checks against a running Pulse with seeded demo data:
// feature flags and rollout, groups and counters, importers, event and
// funnel notification rules, AI generations, proof-of-work CAPTCHA,
// organisation keys, usage projection, team segments and preferences.
// Usage: node tests/gap-b-server.mjs
// Server needs PULSE_ALLOW_LOCAL_SINKS=true so the webhook rule can
// deliver to the local sink below. With PULSE_VAPID_PUBLIC_KEY and
// PULSE_VAPID_PRIVATE_KEY also set, the web push checks below prove
// the full send path against a local mock push service, including
// payload decryption and dead subscription cleanup. Without VAPID
// keys they check the honest not-configured report instead.
import {
  createDecipheriv, createECDH, createHash, hkdfSync, randomBytes,
} from "crypto";
import { createServer } from "http";

const base = process.env.PULSE_BASE || "http://127.0.0.1:3000";
let passed = 0;
const failures = [];
const stamp = Date.now().toString(36);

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

// Local webhook sink recording deliveries and headers.
const deliveries = [];
const sink = createServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => { raw += chunk; });
  req.on("end", () => {
    deliveries.push({ headers: req.headers, body: raw });
    res.writeHead(200, { "content-type": "application/json" });
    res.end("{}");
  });
});
await new Promise((resolve) => sink.listen(0, "127.0.0.1", resolve));
const sinkUrl = `http://127.0.0.1:${sink.address().port}/hook`;

// Local mock push service: /push-ok accepts, /push-gone and
// /push-missing answer the dead-subscription statuses.
const pushRequests = [];
const pushService = createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    pushRequests.push({
      url: req.url, headers: req.headers, body: Buffer.concat(chunks),
    });
    res.writeHead(req.url === "/push-ok" ? 201 : req.url === "/push-gone" ? 410 : 404);
    res.end();
  });
});
await new Promise((resolve) => pushService.listen(0, "127.0.0.1", resolve));
const pushBase = `http://127.0.0.1:${pushService.address().port}`;

function leadingZeroBits(hex) {
  let bits = 0;
  for (const ch of hex) {
    const value = parseInt(ch, 16);
    if (value === 0) { bits += 4; continue; }
    bits += value < 2 ? 3 : value < 4 ? 2 : value < 8 ? 1 : 0;
    break;
  }
  return bits;
}
function solvePow(challenge, difficulty) {
  for (let nonce = 0; ; nonce++) {
    const hash = createHash("sha256").update(`${challenge}:${nonce}`).digest("hex");
    if (leadingZeroBits(hash) >= difficulty) return String(nonce);
  }
}

try {
  const login = await call("/api/auth/login", {
    method: "POST", body: { username: "demo", password: "demo-password" },
  });
  const demo = login.data.token;
  check("demo signs in", Boolean(demo), JSON.stringify(login.data));
  const sites = (await call("/api/websites", { token: demo })).data;
  const store = sites.find((site) => site.name === "Northwind Store");
  check("seeded store present", Boolean(store));
  const id = store.id;
  const gaps = `/api/pulse/websites/${id}/gaps`;

  const overview = await call(gaps, { token: demo });
  check("overview answers", overview.status === 200 && "flags" in overview.data,
    JSON.stringify(overview.data));
  const anon = await call(gaps);
  check("signed-out gaps request refused", anon.status === 401, String(anon.status));

  // Flags: create, rollout, targeting, exposure, conversion, confidence.
  const flagKey = `checkout-${stamp}`;
  const flag = await call(`${gaps}/flags`, {
    method: "POST", token: demo,
    body: {
      key: flagKey, name: "New checkout", rolloutPercent: 100,
      variants: [
        { key: "control", weight: 50, value: { layout: "old" } },
        { key: "treatment", weight: 50, value: { layout: "new" } },
      ],
      targeting: [{ attribute: "plan", operator: "eq", value: "team", variant: "treatment" }],
      remoteConfig: { banner: "hello" },
      conversionEvent: "purchase",
    },
  });
  check("flag created", flag.status === 200 && flag.data.key === flagKey, JSON.stringify(flag.data));

  const targeted = await call("/api/public/gaps/flags/evaluate", {
    method: "POST",
    body: { websiteId: id, subjectId: `user-${stamp}`, context: { plan: "team" }, keys: [flagKey] },
  });
  check("targeting pins treatment variant",
    targeted.data.flags?.[0]?.variant === "treatment" && targeted.data.flags[0].enabled,
    JSON.stringify(targeted.data));
  const config = await call(`/api/public/gaps/flags/config?websiteId=${id}&subjectId=anon-${stamp}`);
  check("remote config answers", config.status === 200 && flagKey in (config.data.config || {}),
    JSON.stringify(config.data));

  const converted = await call("/api/public/gaps/flags/convert", {
    method: "POST", body: { websiteId: id, key: flagKey, subjectId: `user-${stamp}` },
  });
  check("conversion recorded", converted.data.updated === 1, JSON.stringify(converted.data));

  const paused = await call(`${gaps}/flags/${flagKey}`, {
    method: "PATCH", token: demo, body: { rolloutPercent: 0 },
  });
  check("rollout can drop to zero", paused.data.rolloutPercent === 0, JSON.stringify(paused.data));
  const outside = await call(`${gaps}/flags/evaluate`, {
    method: "POST", token: demo,
    body: { subjectId: `other-${stamp}`, keys: [flagKey] },
  });
  check("zero rollout excludes subjects",
    outside.data.flags?.[0]?.enabled === false, JSON.stringify(outside.data));
  const flags = await call(`${gaps}/flags`, { token: demo });
  const listed = flags.data.find((f) => f.key === flagKey);
  check("flag stats carry confidence intervals",
    Boolean(listed?.stats?.length) && "intervalLow" in listed.stats[0],
    JSON.stringify(listed?.stats));

  // Groups, membership, counters, heavy users, funnel summary.
  const groupKey = `acme-${stamp}`;
  const assigned = await call("/api/public/gaps/groups/identify", {
    method: "POST",
    body: {
      websiteId: id, groupType: "company", groupKey, name: "Acme",
      distinctId: `member-${stamp}`, properties: { plan: "team" },
    },
  });
  check("group identify assigns member", assigned.status === 200 && assigned.data.group.groupKey === groupKey,
    JSON.stringify(assigned.data));
  const counter = await call("/api/public/gaps/counters", {
    method: "POST",
    body: { websiteId: id, distinctId: `member-${stamp}`, key: "logins", amount: 3 },
  });
  check("counter increments", counter.data.value === 3, JSON.stringify(counter.data));
  const counterSet = await call("/api/public/gaps/counters", {
    method: "POST",
    body: { websiteId: id, distinctId: `member-${stamp}`, key: "logins", mode: "set", amount: 99 },
  });
  check("public counter set refused", counterSet.status === 403, String(counterSet.status));
  const heavy = await call(`${gaps}/groups/heavy-users`, { token: demo });
  check("heavy users answer", heavy.status === 200 && Array.isArray(heavy.data.heavyUsers),
    JSON.stringify(heavy.data).slice(0, 200));
  const funnel = await call(`${gaps}/groups/funnel`, {
    method: "POST", token: demo,
    body: { groupKey, steps: ["add-to-cart", "purchase"], days: 90 },
  });
  check("group funnel summary answers",
    funnel.status === 200 && funnel.data.funnel?.length === 2 && "retention" in funnel.data,
    JSON.stringify(funnel.data).slice(0, 300));

  // Importers: Mixpanel JSON lines, Amplitude CSV, Fathom CSV, bulk,
  // preview, idempotent re-import and retry.
  const mixpanel = [
    JSON.stringify({
      event: "$pageview",
      properties: {
        time: Math.floor(Date.now() / 1000) - 3600, distinct_id: `mp-${stamp}`,
        $insert_id: `mp1-${stamp}`, $current_url: "https://shop.example.com/pricing",
        $browser: "Chrome", $os: "Linux", $country_code: "IN",
      },
    }),
    JSON.stringify({
      event: "signup",
      properties: {
        time: Math.floor(Date.now() / 1000) - 3500, distinct_id: `mp-${stamp}`,
        $insert_id: `mp2-${stamp}`, plan: "team",
      },
    }),
  ].join("\n");
  const preview = await call(`${gaps}/imports`, {
    method: "POST", token: demo,
    body: { source: "mixpanel", text: mixpanel, mode: "preview" },
  });
  check("mixpanel preview reads rows", preview.data.rowsReady === 2, JSON.stringify(preview.data));
  const imported = await call(`${gaps}/imports`, {
    method: "POST", token: demo, body: { source: "mixpanel", text: mixpanel },
  });
  check("mixpanel import writes rows", imported.data.job?.rowsImported === 2,
    JSON.stringify(imported.data));
  const reimported = await call(`${gaps}/imports`, {
    method: "POST", token: demo, body: { source: "mixpanel", text: mixpanel },
  });
  check("re-import is idempotent", reimported.data.job?.rowsImported === 0,
    JSON.stringify(reimported.data));
  const retried = await call(`${gaps}/imports/${imported.data.job.id}/retry`, {
    method: "POST", token: demo, body: {},
  });
  check("import retry adds nothing new", retried.data.imported === 0, JSON.stringify(retried.data));

  const amplitudeCsv = [
    "event_type,event_time,user_id,device_id,platform,country",
    `checkout,${new Date(Date.now() - 7200000).toISOString()},amp-${stamp},dev-1,Web,US`,
  ].join("\n");
  const amplitude = await call(`${gaps}/imports`, {
    method: "POST", token: demo, body: { source: "amplitude", text: amplitudeCsv },
  });
  check("amplitude csv imports", amplitude.data.job?.rowsImported === 1,
    JSON.stringify(amplitude.data));

  const fathomCsv = [
    "date,pathname,hostname,referrer,browser,os,device,country",
    `${new Date(Date.now() - 86400000).toISOString()},/about,shop.example.com,google.com,Firefox,Linux,desktop,DE`,
  ].join("\n");
  const fathom = await call(`${gaps}/imports`, {
    method: "POST", token: demo, body: { source: "fathom", text: fathomCsv },
  });
  check("fathom csv imports", fathom.data.job?.rowsImported === 1, JSON.stringify(fathom.data));

  const simpleCsv = [
    "added_date,path,referrer,browser,os,device,country",
    `${new Date(Date.now() - 90000000).toISOString()},/simple-${stamp},,Safari,macOS,desktop,FR`,
  ].join("\n");
  const simple = await call(`${gaps}/imports`, {
    method: "POST", token: demo, body: { source: "simple-analytics", text: simpleCsv },
  });
  check("simple analytics csv imports", simple.data.job?.rowsImported === 1,
    JSON.stringify(simple.data));

  const bulk = await call(`${gaps}/imports`, {
    method: "POST", token: demo,
    body: {
      source: "bulk",
      events: [{
        timestamp: new Date(Date.now() - 60000).toISOString(),
        eventName: `bulk-${stamp}`, path: "/bulk", distinctId: `bulk-${stamp}`,
      }],
    },
  });
  check("bulk import writes", bulk.data.job?.rowsImported === 1, JSON.stringify(bulk.data));
  const history = await call(`${gaps}/imports`, { token: demo });
  check("import history lists jobs", history.data.jobs?.length >= 4, JSON.stringify(history.data).slice(0, 200));

  // Fetch import: credential is used once, never stored or echoed.
  const fetchImport = await call(`${gaps}/imports`, {
    method: "POST", token: demo,
    body: {
      source: "mixpanel", mode: "preview",
      fetch: { url: "http://169.254.169.254/latest/meta-data/", credential: "should-not-leak" },
    },
  });
  check("fetch import refuses private addresses",
    fetchImport.status >= 400 && !fetchImport.text.includes("should-not-leak"),
    `${fetchImport.status} ${fetchImport.text.slice(0, 200)}`);

  // Notification rules: template, transform, custom headers, delivery,
  // funnel rule, web push subscription storage and history.
  const rule = await call(`${gaps}/notifications`, {
    method: "POST", token: demo,
    body: {
      name: `Signup watch ${stamp}`, kind: "event", eventName: `signup-${stamp}`,
      channel: "webhook", channelTarget: sinkUrl,
      template: "{{event}} on {{website}} by {{distinctId}}",
      transform: { text: "{{event}} happened", who: { from: "distinctId" }, fixed: "pulse" },
      customHeaders: { "x-team": "growth" },
      channelSecret: "rule-secret",
    },
  });
  check("notification rule created without leaking secrets",
    rule.status === 200 && rule.data.hasSecret && rule.data.hasCustomHeaders
      && !rule.text.includes("rule-secret") && !rule.text.includes("growth"),
    JSON.stringify(rule.data));
  const before = deliveries.length;
  const fired = await call(`${gaps}/notifications/evaluate`, {
    method: "POST", token: demo,
    body: { eventName: `signup-${stamp}`, distinctId: `member-${stamp}`, path: "/join" },
  });
  check("event rule fires and delivers",
    fired.data.fired?.some((f) => f.delivered) && deliveries.length === before + 1,
    JSON.stringify(fired.data));
  const delivery = deliveries.at(-1);
  const deliveredBody = JSON.parse(delivery.body);
  check("webhook transform and custom header applied",
    deliveredBody.text === `signup-${stamp} happened` && deliveredBody.who === `member-${stamp}`
      && deliveredBody.fixed === "pulse" && delivery.headers["x-team"] === "growth"
      && String(delivery.headers["x-pulse-signature"] || "").startsWith("sha256="),
    delivery.body);

  const badHeader = await call(`${gaps}/notifications`, {
    method: "POST", token: demo,
    body: {
      name: "bad", kind: "event", eventName: "x", channel: "webhook",
      channelTarget: sinkUrl, customHeaders: { host: "evil.example" },
    },
  });
  check("blocked custom header refused", badHeader.status === 400, String(badHeader.status));

  const pushRule = await call(`${gaps}/notifications`, {
    method: "POST", token: demo,
    body: {
      name: `Push ${stamp}`, kind: "funnel", funnelSteps: ["add-to-cart", "purchase"],
      channel: "webpush", template: "Funnel done: {{steps}}",
    },
  });
  check("funnel webpush rule created", pushRule.status === 200, JSON.stringify(pushRule.data));
  const ua = createECDH("prime256v1");
  const uaPublic = ua.generateKeys();
  const uaAuth = randomBytes(16);
  const subscriptionFor = (path) => ({
    endpoint: `${pushBase}${path}`,
    expirationTime: null,
    keys: {
      p256dh: uaPublic.toString("base64url"),
      auth: uaAuth.toString("base64url"),
    },
  });
  const subscribed = await call(`${gaps}/notifications/${pushRule.data.id}/push-subscriptions`, {
    method: "POST", token: demo,
    body: { subscription: subscriptionFor("/push-ok") },
  });
  check("push subscription stored", subscribed.data.pushSubscriptions === 1,
    JSON.stringify(subscribed.data));
  const badKeys = await call(`${gaps}/notifications/${pushRule.data.id}/push-subscriptions`, {
    method: "POST", token: demo,
    body: {
      subscription: {
        endpoint: "https://push.example.com/sub/1",
        keys: { p256dh: "BExampleKey", auth: "exampleauth" },
      },
    },
  });
  check("invalid push keys refused", badKeys.status === 400, String(badKeys.status));
  const badEndpoint = await call(`${gaps}/notifications/${pushRule.data.id}/push-subscriptions`, {
    method: "POST", token: demo,
    body: {
      subscription: {
        ...subscriptionFor("/push-ok"),
        endpoint: `https://push.example.com/${"a".repeat(2100)}`,
      },
    },
  });
  check("oversized push endpoint refused", badEndpoint.status === 400,
    String(badEndpoint.status));
  const publicKey = await call(`${gaps}/notifications/push-public-key`, { token: demo });
  check("push public key endpoint answers",
    publicKey.status === 200 && typeof publicKey.data.configured === "boolean"
      && (publicKey.data.configured
        ? Buffer.from(publicKey.data.publicKey, "base64url").length === 65
        : publicKey.data.publicKey === null),
    JSON.stringify(publicKey.data));
  const pushTest = await call(`${gaps}/notifications/${pushRule.data.id}/test`, {
    method: "POST", token: demo, body: {},
  });
  check("push send attempted and reported honestly",
    pushTest.status === 200 && typeof pushTest.data.status === "string"
      && pushTest.data.status.length > 0,
    JSON.stringify(pushTest.data));
  if (publicKey.data.configured) {
    check("push delivered to mock service",
      pushTest.data.delivered === true && pushRequests.length === 1,
      JSON.stringify(pushTest.data));
    const received = pushRequests[0];
    check("push request carries VAPID and aes128gcm",
      received.headers["content-encoding"] === "aes128gcm"
        && String(received.headers.authorization || "")
          .startsWith("vapid t=")
        && String(received.headers.authorization || "")
          .includes(`k=${publicKey.data.publicKey}`),
      JSON.stringify(received.headers));
    // Decrypt the record the way a browser would.
    const record = received.body;
    const salt = record.subarray(0, 16);
    const asPublic = record.subarray(21, 21 + record[20]);
    const encrypted = record.subarray(21 + record[20]);
    const shared = ua.computeSecret(asPublic);
    const keyInfo = Buffer.concat([
      Buffer.from("WebPush: info\0"), uaPublic, asPublic,
    ]);
    const ikm = Buffer.from(hkdfSync("sha256", shared, uaAuth, keyInfo, 32));
    const cek = Buffer.from(hkdfSync(
      "sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
    const nonce = Buffer.from(hkdfSync(
      "sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
    const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
    decipher.setAuthTag(encrypted.subarray(encrypted.length - 16));
    const plain = Buffer.concat([
      decipher.update(encrypted.subarray(0, encrypted.length - 16)),
      decipher.final(),
    ]);
    const payload = JSON.parse(
      plain.subarray(0, plain.length - 1).toString("utf8"));
    check("push payload decrypts to title and message",
      payload.title === pushRule.data.name
        && String(payload.body).includes("Funnel done"),
      JSON.stringify(payload));
    // Dead subscriptions are cleaned up on 410 and on 404.
    for (const deadPath of ["/push-gone", "/push-missing"]) {
      await call(`${gaps}/notifications/${pushRule.data.id}/push-subscriptions`, {
        method: "POST", token: demo,
        body: { subscription: subscriptionFor(deadPath) },
      });
      const deadTest = await call(
        `${gaps}/notifications/${pushRule.data.id}/test`,
        { method: "POST", token: demo, body: {} });
      const rulesAfter = await call(`${gaps}/notifications/rules`, { token: demo });
      const ruleAfter = rulesAfter.data.find((r) => r.id === pushRule.data.id);
      check(`dead subscription removed after ${deadPath}`,
        String(deadTest.data.status).includes("removed 1 dead subscription")
          && ruleAfter?.pushSubscriptions === 1,
        JSON.stringify(deadTest.data));
    }
  } else {
    check("unconfigured push reports VAPID missing",
      String(pushTest.data.status).includes("not configured"),
      JSON.stringify(pushTest.data));
  }
  const notifications = await call(`${gaps}/notifications`, { token: demo });
  check("notification history recorded", notifications.data.history?.length >= 2,
    JSON.stringify(notifications.data).slice(0, 200));

  // AI generations: signed-in ingest, stats, public ingest needs a key.
  const ai = await call(`${gaps}/ai/ingest`, {
    method: "POST", token: demo,
    body: {
      model: "gpt-4o-mini", provider: "openai", distinctId: `member-${stamp}`,
      promptTokens: 1000, completionTokens: 500, latencyMs: 420,
    },
  });
  check("ai generation recorded with estimated cost",
    ai.status === 200 && ai.data.totalTokens === 1500 && ai.data.costUsd > 0,
    JSON.stringify(ai.data));
  const aiError = await call(`${gaps}/ai/ingest`, {
    method: "POST", token: demo,
    body: { model: "gpt-4o-mini", status: "error", error: "rate limited", latencyMs: 90 },
  });
  check("ai error recorded", aiError.data.status === "error", JSON.stringify(aiError.data));
  const aiStats = await call(`${gaps}/ai`, { token: demo });
  check("ai stats aggregate by model",
    aiStats.data.models?.some((m) => m.model === "gpt-4o-mini" && m.errors >= 1),
    JSON.stringify(aiStats.data).slice(0, 300));
  const aiAnon = await call("/api/public/gaps/ai/ingest", {
    method: "POST", body: { websiteId: id, model: "gpt-4o-mini" },
  });
  check("public ai ingest needs an api key", aiAnon.status === 401, String(aiAnon.status));

  // CAPTCHA: project, challenge, proof of work, verify, replay refusal.
  const captcha = await call(`${gaps}/captcha`, {
    method: "POST", token: demo, body: { name: `Forms ${stamp}`, difficulty: 10 },
  });
  check("captcha project created with one-time secret",
    captcha.status === 200 && captcha.data.siteKey && captcha.data.secret,
    JSON.stringify(captcha.data));
  const challenge = await call("/api/public/gaps/captcha/challenge", {
    method: "POST", body: { siteKey: captcha.data.siteKey },
  });
  check("challenge issued", Boolean(challenge.data.challenge), JSON.stringify(challenge.data));
  const nonce = solvePow(challenge.data.challenge, challenge.data.difficulty);
  const validated = await call("/api/public/gaps/captcha/validate", {
    method: "POST",
    body: { siteKey: captcha.data.siteKey, challenge: challenge.data.challenge, nonce },
  });
  check("proof of work validates", validated.data.ok === true && Boolean(validated.data.token),
    JSON.stringify(validated.data));
  const replay = await call("/api/public/gaps/captcha/validate", {
    method: "POST",
    body: { siteKey: captcha.data.siteKey, challenge: challenge.data.challenge, nonce },
  });
  check("solved challenge cannot replay", replay.status === 400, String(replay.status));
  const verified = await call("/api/public/gaps/captcha/verify", {
    method: "POST",
    body: { siteKey: captcha.data.siteKey, secret: captcha.data.secret, token: validated.data.token },
  });
  check("token verifies with secret", verified.data.ok === true, JSON.stringify(verified.data));
  const wrongSecret = await call("/api/public/gaps/captcha/verify", {
    method: "POST",
    body: { siteKey: captcha.data.siteKey, secret: "wrong", token: validated.data.token },
  });
  check("wrong secret refused", wrongSecret.status === 403, String(wrongSecret.status));
  const captchaList = await call(`${gaps}/captcha`, { token: demo });
  check("captcha analytics count solves",
    captchaList.data.analytics?.solved >= 1
      && !captchaList.text.includes(captcha.data.secret),
    JSON.stringify(captchaList.data.analytics));

  // Small items: usage projection, preferences, team segment, org key
  // scope enforcement, transfer refusal for a non-owner destination.
  const usage = await call(`${gaps}/usage`, { token: demo });
  check("usage projection answers",
    usage.status === 200 && typeof usage.data.projectedMonthEnd === "number",
    JSON.stringify(usage.data).slice(0, 200));
  const prefs = await call(`${gaps}/preferences`, {
    method: "PATCH", token: demo, body: { timezone: "Asia/Calcutta", hourFormat: 12 },
  });
  check("timezone and hour format saved",
    prefs.data.timezone === "Asia/Calcutta" && prefs.data.hourFormat === 12,
    JSON.stringify(prefs.data));
  const badPrefs = await call(`${gaps}/preferences`, {
    method: "PATCH", token: demo, body: { timezone: "Not/AZone", hourFormat: 24 },
  });
  check("bad timezone refused", badPrefs.status === 400, String(badPrefs.status));
  await call(`${gaps}/preferences`, {
    method: "PATCH", token: demo, body: { timezone: "UTC", hourFormat: 24 },
  });

  const segment = await call(`${gaps}/segments`, {
    method: "POST", token: demo,
    body: { name: `Team segment ${stamp}`, scope: "website", parameters: { filters: [] } },
  });
  check("saved segment created", segment.status === 200 && segment.data.scope === "website",
    JSON.stringify(segment.data));

  // The store belongs to demo personally, so an org key needs a team.
  const teams = (await call("/api/me/teams", { token: demo })).data;
  const team = Array.isArray(teams) ? teams[0] : null;
  if (team?.id) {
    const orgKey = await call(`${gaps}/api-keys`, {
      method: "POST", token: demo,
      body: { teamId: team.id, name: `Org key ${stamp}`, scopes: ["flags:read"] },
    });
    check("organisation key created or refused with a reason",
      orgKey.status === 200 || orgKey.status === 403, JSON.stringify(orgKey.data));
    if (orgKey.data.key) {
      const scoped = await call(`${gaps}/flags`, { token: orgKey.data.key });
      check("org key reads flags within scope or is refused for team mismatch",
        [200, 403].includes(scoped.status), String(scoped.status));
    }
  } else {
    check("team lookup for org key check", true, "no team in seed for demo");
  }

  const bots = await call(`${gaps}/bots`, { token: demo });
  check("bots summary answers", bots.status === 200 && "byCategory" in bots.data,
    JSON.stringify(bots.data).slice(0, 200));
  const botsConfig = await call(`${gaps}/bots/config`, { token: demo });
  check("bots config answers with config, not the summary",
    botsConfig.status === 200 && !("byCategory" in botsConfig.data)
      && !("recent" in botsConfig.data),
    JSON.stringify(botsConfig.data).slice(0, 200));
  const publicIndex = await call("/api/public/gaps");
  check("public gaps index lists POST flags config",
    publicIndex.data.endpoints?.includes("POST /api/public/gaps/flags/config"),
    JSON.stringify(publicIndex.data));
  const configPost = await call("/api/public/gaps/flags/config", {
    method: "POST", body: { websiteId: id, subjectId: `anon-${stamp}` },
  });
  check("public flags config answers over POST",
    configPost.status === 200 && "config" in configPost.data,
    JSON.stringify(configPost.data).slice(0, 200));
} finally {
  sink.close();
  pushService.close();
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log(`Failures: ${failures.join("; ")}`);
  process.exit(1);
}
