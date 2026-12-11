// Batch three API checks against a running Pulse with seeded demo data:
// search keywords, scroll depth, outbound links, downloads, forms,
// monthly cohorts, API key scopes, CSV import preview, retention
// auto-delete and the public status page.
// Usage: node tests/api-batch3.mjs
const base = process.env.PULSE_BASE || "http://127.0.0.1:3000";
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

const share = await call(`/api/websites/${id}/shares`, {
  method: "POST", token: demo, body: { name: "Batch three share" },
});
const exchange = await call("/api/share", {
  method: "POST", body: { slug: share.data.slug },
});
const shareHeaders = {
  "x-pulse-share-token": exchange.data.token,
  "x-pulse-share-context": share.data.slug,
};
check("share link issued", exchange.status === 200);

const send = (payload, headers = {}) => call("/api/send", {
  method: "POST",
  headers: { "user-agent": "Mozilla/5.0 Chrome/120 Safari/537.36", ...headers },
  body: { type: "event", payload: { website: id, hostname: "shop.example.com", ...payload } },
});

// 1. Search keywords from referrer data.
const searchBefore = await call(
  `/api/pulse/websites/${id}/search-keywords?days=30`, { token: demo });
check("search report has keywords and not-provided visits",
  searchBefore.status === 200 && searchBefore.data.keywords.length >= 4
    && searchBefore.data.notProvidedVisits > 0
    && searchBefore.data.keywordVisits > 0
    && searchBefore.data.limits.length >= 3,
  JSON.stringify(searchBefore.data).slice(0, 240));
check("keyword rows carry engines and landing pages",
  searchBefore.data.keywords.every((row) => row.engines.length && row.landings.length));
check("engines ranked with keyword share",
  searchBefore.data.engines[0].visits >= searchBefore.data.engines.at(-1).visits
    && searchBefore.data.engines.some((engine) => engine.name === "DuckDuckGo"));
const uniqueKeyword = `batch three keyword ${Date.now()}`;
await send({
  id: `batch3-search-${Date.now()}`,
  url: "https://shop.example.com/products/trail-shoes",
  referrer: `https://duckduckgo.com/?q=${encodeURIComponent(uniqueKeyword)}`,
  title: "Trail shoes",
});
await send({
  id: `batch3-google-${Date.now()}`,
  url: "https://shop.example.com/",
  referrer: "https://www.google.com/",
  title: "Home",
});
const searchAfter = await call(
  `/api/pulse/websites/${id}/search-keywords?days=30`, { token: demo });
check("new keyword visit appears",
  searchAfter.data.keywords.some((row) => row.keyword === uniqueKeyword));
check("google visit without words counts as not provided",
  searchAfter.data.notProvidedVisits === searchBefore.data.notProvidedVisits + 1);
const searchShare = await call(`/api/pulse/websites/${id}/search-keywords`,
  { headers: shareHeaders });
check("share token can read search keywords", searchShare.status === 200);
const searchViewer = await call(`/api/pulse/websites/${id}/search-keywords`,
  { token: viewer });
check("viewer cannot read another site search keywords", searchViewer.status === 404);

// 2 to 5. Engagement tracker events.
const engagementBefore = await call(
  `/api/pulse/websites/${id}/engagement?days=30`, { token: demo });
check("engagement seeded totals present",
  engagementBefore.status === 200
    && engagementBefore.data.totals.scrollSamples >= 70
    && engagementBefore.data.totals.outboundClicks >= 35
    && engagementBefore.data.totals.downloads >= 24
    && engagementBefore.data.totals.formSubmissions >= 18,
  JSON.stringify(engagementBefore.data.totals));
check("scroll rows carry average, median and reach",
  engagementBefore.data.scroll.every((row) => row.samples > 0
    && row.avgDepth >= 0 && row.reach50.pct >= row.reach75.pct));

// Two scroll sends in one visit count once, at the deeper value.
const scrollPath = `/batch-three-scroll-${Date.now()}`;
const firstScroll = await send({
  name: "scroll-depth", data: { depth: 40, secret: "drop-me" },
  url: `https://shop.example.com${scrollPath}`,
});
await send({
  name: "scroll-depth", data: { depth: 88 },
  url: `https://shop.example.com${scrollPath}`,
  cache: firstScroll.data.cache,
});
await send({
  name: "outbound-click",
  data: {
    destinationDomain: "example.org",
    destinationPath: "/guide?token=should-not-be-stored",
    linkText: "private words",
  },
  url: "https://shop.example.com/about",
});
await send({
  name: "file-download",
  data: {
    fileName: "../../batch-three-guide.pdf?token=hidden",
    destinationDomain: "shop.example.com",
    destinationPath: "/files/batch-three-guide.pdf?token=hidden",
  },
  url: "https://shop.example.com/products",
});
const formName = `batch-three-form-${Date.now()}`;
await send({
  name: "form-submit",
  data: {
    formName, actionPath: "/contact?next=/secret",
    method: "POST", fieldCount: 3,
    email: "person@example.com", message: "field value must not be stored",
    fields: [{ name: "email", value: "person@example.com" }],
  },
  url: "https://shop.example.com/contact",
});
const engagementAfter = await call(
  `/api/pulse/websites/${id}/engagement?days=30`, { token: demo });
const scrollRow = engagementAfter.data.scroll.find((row) => row.path === scrollPath);
check("scroll visit counted once at deepest point",
  scrollRow?.samples === 1 && scrollRow.avgDepth === 88,
  JSON.stringify(scrollRow));
const outboundRow = engagementAfter.data.outbound
  .find((row) => row.domain === "example.org");
check("outbound destination query is stripped",
  outboundRow?.path === "/guide" && !JSON.stringify(engagementAfter.data).includes("should-not-be-stored"));
const downloadRow = engagementAfter.data.downloads
  .find((row) => row.fileName === "batch-three-guide.pdf");
check("download file name is cleaned",
  Boolean(downloadRow) && downloadRow.extension === "pdf"
    && !JSON.stringify(engagementAfter.data).includes("token=hidden"));
const formRow = engagementAfter.data.forms
  .find((row) => row.formName === formName);
check("form submission recorded without field values",
  formRow?.submissions === 1 && formRow.actionPath === "/contact"
    && formRow.avgFields === 3
    && !JSON.stringify(engagementAfter.data).includes("person@example.com")
    && !JSON.stringify(engagementAfter.data).includes("field value must not be stored"),
  JSON.stringify(formRow));
const engagementShare = await call(`/api/pulse/websites/${id}/engagement`,
  { headers: shareHeaders });
check("share token can read engagement", engagementShare.status === 200);
const engagementSara = await call(`/api/pulse/websites/${blog.id}/engagement`,
  { token: sara });
check("view-only member can read engagement", engagementSara.status === 200);

// 6. Monthly cohorts.
const cohorts = await call(
  `/api/pulse/websites/${id}/monthly-cohorts?months=12`, { token: demo });
const cohortRows = cohorts.data.cohorts.filter((row) => row.size > 0);
check("monthly cohorts have sizes and return rates",
  cohorts.status === 200 && cohortRows.length >= 4
    && cohorts.data.totalVisitors > 0
    && cohorts.data.identifiedSharePct > 0
    && cohorts.data.limits.length >= 3,
  JSON.stringify(cohorts.data).slice(0, 240));
check("cohort month zero is the whole cohort",
  cohortRows.every((row) => row.values[0].rate === 100));
check("future cohort cells are blank, not zero",
  cohortRows.at(-1).values[1].rate === null
    && cohortRows.at(-1).values[1].visitors === null);
check("older cohorts show later months",
  cohortRows[0].values.some((value) => value.offset >= 2 && value.rate !== null));

// 7. API key scopes.
const readKeyResult = await call("/api/me/api-keys", {
  method: "POST", token: demo,
  body: { name: "Batch three read", scope: "read" },
});
const writeKeyResult = await call("/api/me/api-keys", {
  method: "POST", token: demo,
  body: { name: "Batch three write", scope: "write" },
});
const defaultKeyResult = await call("/api/me/api-keys", {
  method: "POST", token: demo, body: { name: "Batch three default" },
});
const readKey = readKeyResult.data.key;
const writeKey = writeKeyResult.data.key;
check("keys created with scopes, default is read-only",
  readKeyResult.status === 201 && readKeyResult.data.scope === "read"
    && writeKeyResult.data.scope === "write"
    && defaultKeyResult.data.scope === "read");
const badScope = await call("/api/me/api-keys", {
  method: "POST", token: demo, body: { name: "Bad scope", scope: "admin" },
});
check("unknown scope refused", badScope.status === 400);

for (const [name, path] of [
  ["search keywords", `/api/pulse/websites/${id}/search-keywords`],
  ["engagement", `/api/pulse/websites/${id}/engagement`],
  ["monthly cohorts", `/api/pulse/websites/${id}/monthly-cohorts`],
  ["websites list", "/api/websites"],
]) {
  const result = await call(path, { token: readKey });
  check(`read key can read ${name}`, result.status === 200, `got ${result.status}`);
}
const readAsk = await call(`/api/pulse/websites/${id}/ask`, {
  method: "POST", token: readKey, body: { question: "Top pages last 7 days" },
});
check("read key can ask a question", readAsk.status === 200, `got ${readAsk.status}`);
for (const [name, path, method, body] of [
  ["create campaign link", `/api/pulse/websites/${id}/campaign-links`, "POST",
    { name: "Nope", url: "https://shop.example.com/", source: "x", medium: "email", campaign: "y" }],
  ["change bot filter", `/api/pulse/websites/${id}/bot-filter`, "PUT", { filterBots: true }],
  ["import rows", `/api/pulse/websites/${id}/import`, "POST",
    { source: "spreadsheet", csv: "date,page\n2026-12-01,/", mode: "preview" }],
  ["delete website", `/api/websites/${id}`, "DELETE", undefined],
  ["create website", "/api/websites", "POST", { name: "Nope", domain: "example.com" }],
]) {
  const result = await call(path, { method, token: readKey, body });
  check(`read key cannot ${name}`, result.status === 403, `got ${result.status}`);
}
for (const [name, path] of [
  ["privacy", `/api/pulse/websites/${id}/privacy`],
  ["import history", `/api/pulse/websites/${id}/import`],
  ["webhooks and badge token", `/api/pulse/websites/${id}/webhooks`],
  ["status page settings", `/api/pulse/websites/${id}/status-page`],
  ["share list", `/api/websites/${id}/shares`],
  ["event export", `/api/websites/${id}/export?format=csv`],
  ["alert rules", `/api/pulse/websites/${id}/alerts`],
  ["report schedules", `/api/pulse/websites/${id}/reports`],
]) {
  const result = await call(path, { token: readKey });
  check(`read key cannot open ${name}`, result.status === 403, `got ${result.status}`);
}
for (const [name, path, method, body] of [
  ["manage keys", "/api/me/api-keys", "GET", undefined],
  ["widen own scope", `/api/me/api-keys/${readKeyResult.data.id}`, "PATCH", { scope: "write" }],
  ["admin users", "/api/admin/users", "GET", undefined],
  ["change password", "/api/me/password", "POST",
    { currentPassword: "demo-password", newPassword: "demo-password-2" }],
]) {
  const result = await call(path, { method, token: readKey, body });
  check(`read key cannot ${name}`, result.status === 403, `got ${result.status}`);
}
const writePrivacy = await call(`/api/pulse/websites/${id}/privacy`, { token: writeKey });
check("write key can read operator settings", writePrivacy.status === 200);
const writeCampaign = await call(`/api/pulse/websites/${id}/campaign-links`, {
  method: "POST", token: writeKey,
  body: {
    name: "Batch three write link", url: "https://shop.example.com/sale",
    source: "batch3", medium: "email", campaign: "scope-check",
  },
});
check("write key can create a campaign link", writeCampaign.status === 200);
if (writeCampaign.data.createdId) {
  const removed = await call(
    `/api/pulse/websites/${id}/campaign-links/${writeCampaign.data.createdId}`,
    { method: "DELETE", token: writeKey });
  check("write key can delete its campaign link", removed.status === 200);
}
for (const [name, path] of [
  ["manage keys", "/api/me/api-keys"],
  ["admin users", "/api/admin/users"],
]) {
  const result = await call(path, { token: writeKey });
  check(`write key still cannot ${name}`, result.status === 403, `got ${result.status}`);
}
// Narrow and widen in place with a session.
const widened = await call(`/api/me/api-keys/${readKeyResult.data.id}`, {
  method: "PATCH", token: demo, body: { scope: "write" },
});
check("session can widen a key scope", widened.status === 200 && widened.data.scope === "write");
const widenedPrivacy = await call(`/api/pulse/websites/${id}/privacy`, { token: readKey });
check("widened key reaches operator settings", widenedPrivacy.status === 200);
const narrowed = await call(`/api/me/api-keys/${readKeyResult.data.id}`, {
  method: "PATCH", token: demo, body: { scope: "read" },
});
const narrowedPrivacy = await call(`/api/pulse/websites/${id}/privacy`, { token: readKey });
check("narrowed key loses operator access at once",
  narrowed.status === 200 && narrowedPrivacy.status === 403);

// 8. CSV import with preview, on a scratch website.
const scratch = await call("/api/websites", {
  method: "POST", token: demo,
  body: { name: "Batch three scratch", domain: "scratch.example.com" },
});
const scratchId = scratch.data.id;
check("scratch website created", scratch.status === 200 || scratch.status === 201,
  `got ${scratch.status}`);
const csvDate = new Date(Date.now() - 2 * 86400000).toISOString();
const csv = [
  "date,page,event,source,browser,device,country,user id",
  `${csvDate},/imported-one,,newsletter,Chrome,desktop,IN,reader-1`,
  `${csvDate},/imported-two,signup,newsletter,Chrome,desktop,IN,reader-1`,
  `${csvDate},/imported-one,,newsletter,Chrome,desktop,IN,reader-1`,
  `not-a-date,/broken,,newsletter,Chrome,desktop,IN,reader-2`,
  `${new Date(Date.now() + 7 * 86400000).toISOString()},/future,,newsletter,Chrome,desktop,IN,reader-3`,
].join("\n");
const preview = await call(`/api/pulse/websites/${scratchId}/import`, {
  method: "POST", token: demo,
  body: { source: "spreadsheet", csv, mode: "preview" },
});
check("import preview counts without writing",
  preview.status === 200 && preview.data.rowsValid === 3
    && preview.data.rowsSkipped === 2 && preview.data.wouldImport === 3
    && preview.data.sample.length === 3,
  JSON.stringify(preview.data).slice(0, 240));
const scratchPrivacyBefore = await call(
  `/api/pulse/websites/${scratchId}/privacy`, { token: demo });
check("preview wrote no events", scratchPrivacyBefore.data.counts.events === 0);
const imported = await call(`/api/pulse/websites/${scratchId}/import`, {
  method: "POST", token: demo,
  body: { source: "spreadsheet", csv, mode: "import" },
});
check("import writes valid rows including a repeated row",
  imported.data.rowsImported === 3 && imported.data.rowsSkipped === 2,
  JSON.stringify(imported.data).slice(0, 200));
const reimported = await call(`/api/pulse/websites/${scratchId}/import`, {
  method: "POST", token: demo,
  body: { source: "spreadsheet", csv, mode: "import" },
});
check("same file again adds nothing",
  reimported.data.rowsImported === 0 && reimported.data.alreadyImportedFile === true);
const reordered = [csv.split("\n")[0], ...csv.split("\n").slice(1).reverse()].join("\n");
const reorderedResult = await call(`/api/pulse/websites/${scratchId}/import`, {
  method: "POST", token: demo,
  body: { source: "spreadsheet", csv: reordered, mode: "import" },
});
check("reordered rows do not double the numbers",
  reorderedResult.data.rowsImported === 0,
  JSON.stringify(reorderedResult.data).slice(0, 200));
const unterminated = await call(`/api/pulse/websites/${scratchId}/import`, {
  method: "POST", token: demo,
  body: { source: "spreadsheet", csv: 'date,page\n2026-12-01,"/open', mode: "preview" },
});
check("unterminated quoted field refused", unterminated.status === 400);
const duplicateHeader = await call(`/api/pulse/websites/${scratchId}/import`, {
  method: "POST", token: demo,
  body: { source: "spreadsheet", csv: "date,date,page\n2026-12-01,2026-12-01,/", mode: "preview" },
});
check("duplicate header refused", duplicateHeader.status === 400);
const hostile = await call(`/api/pulse/websites/${scratchId}/import`, {
  method: "POST", token: demo,
  body: {
    source: "spreadsheet", mode: "import",
    csv: [
      "date,page,event,source,browser,device,country,user id",
      `${csvDate},/formula,=2+5,newsletter,Chrome,desktop,IN,reader-9`,
      `${csvDate},javascript:alert(1),,newsletter,Chrome,desktop,IN,reader-9`,
      `${csvDate},/extra,,newsletter,Chrome,desktop,IN,reader-9,extra-cell`,
    ].join("\n"),
  },
});
check("hostile import rows are checked",
  hostile.data.rowsImported === 2 && hostile.data.rowsSkipped === 1
    && hostile.data.errors.some((error) => error.reason.includes("more cells")),
  JSON.stringify(hostile.data).slice(0, 240));
const scratchExport = await fetch(
  `${base}/api/websites/${scratchId}/export?format=csv&startAt=${Date.now() - 7 * 86400000}&endAt=${Date.now()}`,
  { headers: { authorization: `Bearer ${demo}` } });
const scratchExportText = await scratchExport.text();
check("export escapes a formula-like imported value",
  scratchExport.status === 200 && scratchExportText.includes("'=2+5")
    && !scratchExportText.includes(",=2+5"),
  scratchExportText.slice(0, 200));

// 9. Retention control with automatic deletion.
let admin = await login("admin", process.env.ADMIN_PASSWORD || "suite-admin-password");
if (!admin) {
  admin = await login("admin", "change-me-now");
  if (admin) {
    await call("/api/me/password", {
      method: "POST", token: admin,
      body: { currentPassword: "change-me-now", newPassword: "suite-admin-password" },
    });
    admin = await login("admin", "suite-admin-password");
  }
}
check("admin signs in for scheduler run", Boolean(admin));
const oldDate = new Date(Date.now() - 40 * 86400000).toISOString();
const oldCsv = [
  "date,page,event,source,browser,device,country,user id",
  `${oldDate},/old-page,,newsletter,Chrome,desktop,IN,old-reader`,
  `${csvDate},/recent-page,,newsletter,Chrome,desktop,IN,recent-reader`,
].join("\n");
await call(`/api/pulse/websites/${scratchId}/import`, {
  method: "POST", token: demo,
  body: { source: "spreadsheet", csv: oldCsv, mode: "import" },
});
const retentionOff = await call(`/api/pulse/websites/${scratchId}/privacy`, {
  method: "PUT", token: demo,
  body: { retentionDays: 30, retentionAutoDelete: false },
});
check("retention saved with automatic deletion off",
  retentionOff.data.retentionDays === 30
    && retentionOff.data.retentionAutoDelete === false
    && retentionOff.data.wouldDeleteEvents >= 1
    && retentionOff.data.nextAutoCleanupAt === null,
  JSON.stringify(retentionOff.data).slice(0, 240));
const countsBeforeAuto = retentionOff.data.counts.events;
if (admin) {
  const runOff = await call("/api/pulse/scheduler", {
    method: "POST", token: admin, body: { job: "retention" },
  });
  check("scheduler retention job runs", runOff.status === 200
    && runOff.data.result.ok === true, JSON.stringify(runOff.data).slice(0, 200));
}
const afterOff = await call(`/api/pulse/websites/${scratchId}/privacy`, { token: demo });
check("automatic deletion off keeps old events",
  afterOff.data.counts.events === countsBeforeAuto);
const retentionOn = await call(`/api/pulse/websites/${scratchId}/privacy`, {
  method: "PUT", token: demo,
  body: { retentionDays: 30, retentionAutoDelete: true },
});
check("automatic deletion on shows next cleanup",
  retentionOn.data.retentionAutoDelete === true
    && Boolean(retentionOn.data.nextAutoCleanupAt));
if (admin) {
  await call("/api/pulse/scheduler", {
    method: "POST", token: admin, body: { job: "retention" },
  });
}
const afterOn = await call(`/api/pulse/websites/${scratchId}/privacy`, { token: demo });
check("scheduler deletes raw events older than the cutoff",
  afterOn.data.counts.events < countsBeforeAuto
    && afterOn.data.wouldDeleteEvents === 0
    && Boolean(afterOn.data.lastCleanupAt),
  JSON.stringify(afterOn.data.counts));
const manualCleanup = await call(
  `/api/pulse/websites/${scratchId}/privacy/cleanup`,
  { method: "POST", token: demo });
check("manual cleanup still works and reports counts",
  manualCleanup.status === 200 && manualCleanup.data.deleted.events === 0);

// 10. Public status page per website.
const statusState = await call(`/api/pulse/websites/${id}/status-page`, { token: demo });
check("seeded status page is on with a slug",
  statusState.data.enabled === true && Boolean(statusState.data.slug));
const publicPage = await fetch(`${base}/status/${statusState.data.slug}`);
const publicText = await publicPage.text();
check("public status page answers without sign-in",
  publicPage.status === 200 && publicText.includes("Northwind Store")
    && publicText.includes("Uptime, 30 days"));
check("public status page is noindex and no-store",
  publicPage.headers.get("x-robots-tag") === "noindex"
    && (publicPage.headers.get("cache-control") || "").includes("no-store"));
check("public status page hides visitors, monitor and errors",
  !publicText.includes("visitors today")
    && !publicText.includes("127.0.0.1:4010")
    && !publicText.includes("HTTP 503")
    && !publicText.includes("northwind-badge-demo"));
const guessed = await fetch(`${base}/status/northwind-store`);
check("guessing the site name does not find the page", guessed.status === 404);
const docsStatus = await call(`/api/pulse/websites/${docs.id}/status-page`, { token: demo });
const docsEnabled = await call(`/api/pulse/websites/${docs.id}/status-page`, {
  method: "PUT", token: demo, body: { action: "enable" },
});
check("status page can be switched on per website",
  docsEnabled.data.enabled === true && Boolean(docsEnabled.data.slug));
const docsPage = await fetch(`${base}/status/${docsEnabled.data.slug}`);
check("new public page answers", docsPage.status === 200);
const docsRotated = await call(`/api/pulse/websites/${docs.id}/status-page`, {
  method: "PUT", token: demo, body: { action: "rotate" },
});
const oldSlugPage = await fetch(`${base}/status/${docsEnabled.data.slug}`);
const newSlugPage = await fetch(`${base}/status/${docsRotated.data.slug}`);
check("rotating the address kills the old one",
  docsRotated.data.slug !== docsEnabled.data.slug
    && oldSlugPage.status === 404 && newSlugPage.status === 200);
await call(`/api/pulse/websites/${docs.id}/status-page`, {
  method: "PUT", token: demo, body: { action: "disable" },
});
const disabledPage = await fetch(`${base}/status/${docsRotated.data.slug}`);
check("disabled status page is not found", disabledPage.status === 404);
const statusShare = await call(`/api/pulse/websites/${id}/status-page`,
  { headers: shareHeaders });
check("share token cannot read status settings", statusShare.status === 401);
void docsStatus;

// Cleanup: keys and the scratch website.
for (const keyId of [readKeyResult.data.id, writeKeyResult.data.id, defaultKeyResult.data.id]) {
  await call(`/api/me/api-keys/${keyId}`, { method: "DELETE", token: demo });
}
const revokedRead = await call("/api/websites", { token: readKey });
check("revoked key stops working", revokedRead.status === 401);
await call(`/api/websites/${scratchId}`, { method: "DELETE", token: demo });

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log("Failures:", failures.join("; "));
  process.exit(1);
}
