// Scriptable proof for the two critical fixes, for recording against a
// running seeded instance. Every step logs method, path, status and the
// expected status, so the recording and the log line up per action.
//
// Required environment:
//   PULSE_BASE          e.g. http://localhost:3000
//   OWNER_TOKEN         session token of a user who owns OWN_WEBSITE_ID
//   OWN_WEBSITE_ID      website the owner can view
//   OTHER_WEBSITE_ID   website the owner cannot view
// Optional:
//   VIEWER_TOKEN        view-only or guest token for OWN_WEBSITE_ID;
//                       defaults to OWNER_TOKEN for the SQL steps
//
// Usage: node tests/security-lane-a-http.mjs
const base = (process.env.PULSE_BASE || "").replace(/\/+$/, "");
const ownerToken = process.env.OWNER_TOKEN || "";
const viewerToken = process.env.VIEWER_TOKEN || ownerToken;
const ownWebsiteId = process.env.OWN_WEBSITE_ID || "";
const otherWebsiteId = process.env.OTHER_WEBSITE_ID || "";
if (!base || !ownerToken || !ownWebsiteId || !otherWebsiteId) {
  console.error("Set PULSE_BASE, OWNER_TOKEN, OWN_WEBSITE_ID and OTHER_WEBSITE_ID");
  process.exit(2);
}

let failures = 0;
async function step(name, method, path, { token, shareToken, body, expect }) {
  const headers = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  if (shareToken) headers["x-pulse-share-token"] = shareToken;
  const res = await fetch(`${base}${path}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text.slice(0, 200); }
  const ok = expect.includes(res.status);
  if (!ok) failures += 1;
  console.log(`${ok ? "ok" : "FAIL"} - ${name}: ${method} ${path} -> ${res.status} (expected ${expect.join(" or ")})`);
  if (!ok) console.log(`  body: ${text.slice(0, 300)}`);
  return { status: res.status, data };
}

const boardBody = (websiteId, name) => ({
  name,
  parameters: {
    rows: [{
      id: "row-1",
      columns: [{
        id: "col-1",
        widget: { type: "website-metrics", entityType: "website", entityId: websiteId },
      }],
    }],
  },
});

// Critical 1: SQL sandbox escape blocked, legitimate query works.
await step("unscoped SQL query refused", "POST",
  `/api/pulse/websites/${ownWebsiteId}/gaps/sql`,
  {
    token: viewerToken,
    body: { sql: 'SELECT u.username, u.password_hash FROM pageviews, "user" u LIMIT 500' },
    expect: [400],
  });
await step("sql legitimate query works", "POST",
  `/api/pulse/websites/${ownWebsiteId}/gaps/sql`,
  {
    token: viewerToken,
    body: { sql: "SELECT path, count(*) AS views FROM pageviews GROUP BY path ORDER BY views DESC LIMIT 20" },
    expect: [200],
  });

// Board access checks: unowned target refused, legitimate share works.
await step("board pointing at unowned website refused", "POST", "/api/boards",
  { token: ownerToken, body: boardBody(otherWebsiteId, "access check probe"), expect: [403] });
const board = await step("board pointing at own website works", "POST", "/api/boards",
  { token: ownerToken, body: boardBody(ownWebsiteId, "Lane A proof board"), expect: [200] });
const boardId = board.data?.id;
if (!boardId) {
  console.log("FAIL - proof board id missing, cannot continue share steps");
  process.exit(1);
}
const share = await step("board share creation works", "POST",
  `/api/boards/${boardId}/shares`,
  { token: ownerToken, body: { name: "Lane A proof share" }, expect: [200] });
const slug = share.data?.slug;
const exchange = await step("share slug exchange works", "POST", "/api/share",
  { body: { slug }, expect: [200] });
const shareToken = exchange.data?.token;
await step("share token reads own website stats", "GET",
  `/api/websites/${ownWebsiteId}/stats`, { shareToken, expect: [200] });
await step("share token cannot read unowned website stats", "GET",
  `/api/websites/${otherWebsiteId}/stats`, { shareToken, expect: [401, 404] });

console.log(failures ? `\n${failures} step(s) failed` : "\nAll proof steps passed");
process.exit(failures ? 1 : 0);
