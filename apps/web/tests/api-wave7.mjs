// Wave 7 API checks: admin, settings and account security, plus the
// permission matrix around them. Runs against a seeded local Pulse.
// Usage: node tests/api-wave7.mjs
// Env: PULSE_BASE (default http://127.0.0.1:3000), SSO_SECRET for the
// single sign-on exchange check (skipped with a note when unset).
import { createHmac } from "crypto";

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
  return { status: res.status, data, text };
}
async function login(username, password) {
  return call("/api/auth/login", { method: "POST", body: { username, password } });
}

// TOTP for the seeded demo secret on the maya account.
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32Decode(text) {
  let bits = 0, value = 0;
  const bytes = [];
  for (const char of text) {
    value = (value << 5) | BASE32.indexOf(char);
    bits += 5;
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(bytes);
}
function totp(secret, at = Date.now()) {
  const counter = Math.floor(at / 30000);
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", base32Decode(secret)).update(message).digest();
  const offset = digest[digest.length - 1] & 15;
  const binary = ((digest[offset] & 127) << 24) | ((digest[offset + 1] & 255) << 16)
    | ((digest[offset + 2] & 255) << 8) | (digest[offset + 3] & 255);
  return String(binary % 1_000_000).padStart(6, "0");
}
const MAYA_SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
const stamp = Date.now().toString(36);

// Prior waves still answer.
const demoLogin = await login("demo", "demo-password");
check("demo signs in without two-factor", Boolean(demoLogin.data.token));
const demo = demoLogin.data.token;
const sites = (await call("/api/websites", { token: demo })).data;
const store = sites.find((site) => site.name === "Northwind Store");
check("seeded sites present", Boolean(store));
for (const [name, path] of [
  ["overview stats", `/api/websites/${store.id}/stats?startAt=${Date.now() - 30 * 864e5}&endAt=${Date.now()}`],
  ["teams", "/api/teams"],
  ["boards", "/api/boards"],
  ["rollup", "/api/pulse/rollup"],
  ["onboarding", "/api/pulse/onboarding"],
]) {
  const result = await call(path, { token: demo });
  check(`prior wave: ${name}`, result.status === 200, `got ${result.status}`);
}

// Admin session: first admin changes password once, then reuse. The seed
// password only works before that change, so accept either state.
let adminLogin = await login("admin", process.env.ADMIN_PASSWORD || "suite-admin-password");
if (!adminLogin.data.token) {
  adminLogin = await login("admin", "change-me-now");
  if (adminLogin.data.token) {
    const changed = await call("/api/me/password", {
      method: "POST", token: adminLogin.data.token,
      body: { currentPassword: "change-me-now", newPassword: "suite-admin-password" },
    });
    check("admin forced password change", changed.status === 200);
    adminLogin = await login("admin", "suite-admin-password");
  }
}
const admin = adminLogin.data.token;
check("admin signs in", Boolean(admin));

// Permission matrix: non-admins and guests stay out of admin surfaces.
for (const [name, path, method, body] of [
  ["admin users list", "/api/admin/users", "GET"],
  ["admin teams list", "/api/admin/teams", "GET"],
  ["admin websites list", "/api/admin/websites", "GET"],
  ["create user", "/api/users", "POST", { username: `x${stamp}`, password: "password-123", role: "user" }],
  ["global two-factor policy", "/api/admin/2fa/global", "POST", { required: false }],
  ["audit log", "/api/pulse/audit", "GET"],
  ["scheduler", "/api/pulse/scheduler", "GET"],
  ["mail settings", "/api/pulse/settings", "GET"],
]) {
  const asDemo = await call(path, { method, token: demo, body });
  check(`non-admin refused: ${name}`, asDemo.status === 403, `got ${asDemo.status}`);
  const asGuest = await call(path, { method, body });
  check(`guest refused: ${name}`, asGuest.status === 401, `got ${asGuest.status}`);
}

// Admin lists carry the seeded accounts and ownership.
const adminUsers = await call("/api/admin/users", { token: admin });
check("admin users list", adminUsers.status === 200
  && adminUsers.data.data.some((user) => user.username === "maya" && user.twoFactorEnabled)
  && adminUsers.data.data.some((user) => user.username === "viewer" && user.role === "view-only"));
const searched = await call("/api/admin/users?search=maya", { token: admin });
check("admin users search", searched.data.total === 1);
const adminTeams = await call("/api/admin/teams", { token: admin });
check("admin teams list", adminTeams.status === 200 && adminTeams.data.length >= 1
  && adminTeams.data[0].memberCount >= 4);
const adminSites = await call("/api/admin/websites", { token: admin });
check("admin websites list with owner", adminSites.status === 200
  && adminSites.data.some((site) => site.name === "Northwind Store" && site.owner));
const teamId = adminTeams.data[0].id;

// User lifecycle through the admin surface.
const tempName = `temp-${stamp}`;
const created = await call("/api/users", {
  method: "POST", token: admin,
  body: { username: tempName, password: "temp-password-1", role: "user", displayName: "Temp" },
});
check("admin creates user", created.status === 201, `got ${created.status}`);
const tempId = created.data.id;
const duplicate = await call("/api/users", {
  method: "POST", token: admin,
  body: { username: tempName, password: "temp-password-1", role: "user" },
});
check("duplicate username refused", duplicate.status === 409);
const shortPassword = await call("/api/users", {
  method: "POST", token: admin,
  body: { username: `short-${stamp}`, password: "short", role: "user" },
});
check("short password refused", shortPassword.status === 400);
const tempLogin = await login(tempName, "temp-password-1");
check("created user can sign in", Boolean(tempLogin.data.token));
const temp = tempLogin.data.token;

// Self-service limits: no privilege escalation through the user route.
const escalate = await call(`/api/users/${tempId}`, {
  method: "POST", token: temp, body: { role: "admin" },
});
check("user cannot promote themselves", escalate.status === 403);
const renameSelf = await call(`/api/users/${tempId}`, {
  method: "POST", token: temp, body: { displayName: "Temp Renamed" },
});
check("user can change own display name", renameSelf.status === 200
  && renameSelf.data.displayName === "Temp Renamed");
const readOther = await call(`/api/users/${tempId}`, { token: demo });
check("user cannot read another account", readOther.status === 403);
const ownTeams = await call(`/api/users/${tempId}/teams`, { token: temp });
check("user reads own teams", ownTeams.status === 200 && Array.isArray(ownTeams.data));
const ownSites = await call(`/api/users/${tempId}/websites`, { token: temp });
check("user reads own websites", ownSites.status === 200 && ownSites.data.length === 0);
const adminEdit = await call(`/api/users/${tempId}`, {
  method: "POST", token: admin, body: { role: "view-only" },
});
check("admin changes role", adminEdit.status === 200 && adminEdit.data.role === "view-only");
const deleteSelf = await call(`/api/users/${adminLogin.data.user.id}`, {
  method: "DELETE", token: admin,
});
check("admin cannot delete own account", deleteSelf.status === 400);

// Two-factor: maya is enrolled in the seed.
const mayaLogin = await login("maya", "maya-password");
check("enrolled user gets partial token, no session",
  mayaLogin.data.requiresTwoFactor === true && Boolean(mayaLogin.data.partialToken)
  && !mayaLogin.data.token);
const partial = mayaLogin.data.partialToken;
const partialAsSession = await call("/api/me", { token: partial });
check("partial token is not a session", partialAsSession.status === 401);
const partialOnData = await call("/api/websites", { token: partial });
check("partial token cannot read data", partialOnData.status === 401);
const wrongCode = await call("/api/2fa/verify", {
  method: "POST", body: { partialToken: partial, code: "000000" === totp(MAYA_SECRET) ? "111111" : "000000" },
});
check("wrong code refused", wrongCode.status === 401);
const mayaCode = totp(MAYA_SECRET);
const mayaVerified = await call("/api/2fa/verify", {
  method: "POST", body: { partialToken: partial, code: mayaCode },
});
check("correct code completes sign-in", mayaVerified.status === 200
  && Boolean(mayaVerified.data.token), `got ${mayaVerified.status}`);
const maya = mayaVerified.data.token;
const replayLogin = await login("maya", "maya-password");
const replay = await call("/api/2fa/verify", {
  method: "POST",
  body: { partialToken: replayLogin.data.partialToken, code: mayaCode },
});
check("accepted code cannot be replayed", replay.status === 401);
const backupLogin = await login("maya", "maya-password");
const backupUsed = await call("/api/2fa/verify", {
  method: "POST",
  body: { partialToken: backupLogin.data.partialToken, code: "MAYA-0001" },
});
check("backup code signs in", backupUsed.status === 200);
const backupAgainLogin = await login("maya", "maya-password");
const backupAgain = await call("/api/2fa/verify", {
  method: "POST",
  body: { partialToken: backupAgainLogin.data.partialToken, code: "MAYA-0001" },
});
check("backup code works once only", backupAgain.status === 401);
const mayaStatus = await call("/api/2fa/status", { token: maya });
check("two-factor status for enrolled user", mayaStatus.data.enabled === true
  && mayaStatus.data.backupCodesLeft === 2);

// Full enrolment flow on the temp account, then disable.
const tempFresh = await login(tempName, "temp-password-1");
const tempToken = tempFresh.data.token;
const initiate = await call("/api/2fa/setup/initiate", {
  method: "POST", token: tempToken, body: {},
});
check("setup initiate returns secret", initiate.status === 200
  && initiate.data.secret.length >= 26 && initiate.data.otpauthUrl.startsWith("otpauth://"));
const badConfirm = await call("/api/2fa/setup/confirm", {
  method: "POST", token: tempToken, body: { code: "000000" === totp(initiate.data.secret) ? "111111" : "000000" },
});
check("setup confirm rejects wrong code", badConfirm.status === 401);
const confirm = await call("/api/2fa/setup/confirm", {
  method: "POST", token: tempToken, body: { code: totp(initiate.data.secret) },
});
check("setup confirm enables and shows backup codes once",
  confirm.status === 200 && confirm.data.backupCodes.length === 8);
const initiateAgain = await call("/api/2fa/setup/initiate", {
  method: "POST", token: confirm.data.token, body: {},
});
check("setup initiate refused while enabled", initiateAgain.status === 409);
const disableWrongPassword = await call("/api/2fa/disable", {
  method: "POST", token: confirm.data.token,
  body: { password: "not-the-password", code: confirm.data.backupCodes[0] },
});
check("disable needs the password", disableWrongPassword.status === 401);
const disabled = await call("/api/2fa/disable", {
  method: "POST", token: confirm.data.token,
  body: { password: "temp-password-1", code: confirm.data.backupCodes[0] },
});
check("disable with password and backup code", disabled.status === 200);
const tempAfterDisable = await login(tempName, "temp-password-1");
check("password-only sign-in after disable", Boolean(tempAfterDisable.data.token));

// Required policy: per user, then restricted session completes setup.
const requireTemp = await call(`/api/admin/users/${tempId}/2fa`, {
  method: "POST", token: admin, body: { required: true },
});
check("admin requires two-factor for a user", requireTemp.status === 200);
const restrictedLogin = await login(tempName, "temp-password-1");
check("required user gets setup-restricted session",
  restrictedLogin.data.twoFactorSetupRequired === true && Boolean(restrictedLogin.data.token));
const restricted = restrictedLogin.data.token;
const restrictedData = await call("/api/websites", { token: restricted });
check("restricted session cannot read data", restrictedData.status === 403);
const restrictedAdmin = await call("/api/admin/users", { token: restricted });
check("restricted session cannot reach admin", restrictedAdmin.status === 403);
const restrictedStatus = await call("/api/2fa/status", { token: restricted });
check("restricted session can see setup status", restrictedStatus.status === 200
  && restrictedStatus.data.required === true);
const restrictedSetup = await call("/api/2fa/setup/initiate", {
  method: "POST", token: restricted, body: {},
});
const restrictedConfirm = await call("/api/2fa/setup/confirm", {
  method: "POST", token: restricted, body: { code: totp(restrictedSetup.data.secret) },
});
check("restricted session completes setup", restrictedConfirm.status === 200);
const fullAfterSetup = await call("/api/websites", { token: restrictedConfirm.data.token });
check("full session after setup", fullAfterSetup.status === 200);
const disableWhileRequired = await call("/api/2fa/disable", {
  method: "POST", token: restrictedConfirm.data.token,
  body: { password: "temp-password-1", code: restrictedConfirm.data.backupCodes[0] },
});
check("cannot disable while required", disableWhileRequired.status === 403);
const inspect = await call(`/api/admin/users/${tempId}/2fa`, { token: admin });
check("admin inspects enrolment", inspect.status === 200 && inspect.data.enabled === true);
const reset = await call(`/api/admin/users/${tempId}/2fa`, { method: "DELETE", token: admin });
check("admin resets enrolment", reset.status === 200);
const afterReset = await call(`/api/admin/users/${tempId}/2fa`, { token: admin });
check("enrolment gone after reset", afterReset.data.enabled === false);
await call(`/api/admin/users/${tempId}/2fa`, {
  method: "POST", token: admin, body: { required: false },
});

// Team and global policy switches answer and restore.
const teamPolicy = await call(`/api/admin/teams/${teamId}/2fa`, {
  method: "POST", token: admin, body: { required: true },
});
check("admin sets team policy", teamPolicy.status === 200 && teamPolicy.data.twoFactorRequired === true);
const demoUnderTeamPolicy = await login("demo", "demo-password");
check("team policy restricts members at sign-in",
  demoUnderTeamPolicy.data.twoFactorSetupRequired === true);
await call(`/api/admin/teams/${teamId}/2fa`, {
  method: "POST", token: admin, body: { required: false },
});
const globalRefused = await call("/api/admin/2fa/global", {
  method: "POST", token: admin, body: { required: true },
});
check("unenrolled admin cannot switch on global policy", globalRefused.status === 400);
// A second admin who is enrolled can switch it on and back off.
const admin2Name = `admin2-${stamp}`;
const admin2Created = await call("/api/users", {
  method: "POST", token: admin,
  body: { username: admin2Name, password: "admin2-password-1", role: "admin" },
});
const admin2Login = await login(admin2Name, "admin2-password-1");
const admin2Setup = await call("/api/2fa/setup/initiate", {
  method: "POST", token: admin2Login.data.token, body: {},
});
const admin2Confirm = await call("/api/2fa/setup/confirm", {
  method: "POST", token: admin2Login.data.token,
  body: { code: totp(admin2Setup.data.secret) },
});
const globalPolicy = await call("/api/admin/2fa/global", {
  method: "POST", token: admin2Confirm.data.token, body: { required: true },
});
check("enrolled admin sets global policy", globalPolicy.status === 200);
const demoUnderGlobal = await call("/api/websites", { token: demo });
check("global policy restricts existing sessions", demoUnderGlobal.status === 403);
await call("/api/admin/2fa/global", {
  method: "POST", token: admin2Confirm.data.token, body: { required: false },
});
const demoRestored = await call("/api/websites", { token: demo });
check("access returns when policy is lifted", demoRestored.status === 200);
await call(`/api/users/${admin2Created.data.id}`, { method: "DELETE", token: admin });

// API keys: create, use on data, blocked on credential and admin surfaces.
const keyCreated = await call("/api/me/api-keys", {
  method: "POST", token: demo, body: { name: `wave7 check ${stamp}` },
});
check("api key created with one-time plain value", keyCreated.status === 201
  && keyCreated.data.key.startsWith("pulse_"));
const plainKey = keyCreated.data.key;
const keyList = await call("/api/me/api-keys", { token: demo });
check("key list is masked", keyList.data.every((key) => !key.key && key.maskedKey.includes("...")));
const keyOnData = await call("/api/websites", { token: plainKey });
check("api key reads data", keyOnData.status === 200);
for (const [name, path, method, body] of [
  ["password change", "/api/me/password", "POST", { currentPassword: "demo-password", newPassword: "demo-password-2" }],
  ["key management", "/api/me/api-keys", "GET"],
  ["two-factor status", "/api/2fa/status", "GET"],
  ["admin users", "/api/admin/users", "GET"],
  ["user admin", "/api/users", "POST", { username: `key${stamp}`, password: "password-123" }],
  ["audit log", "/api/pulse/audit", "GET"],
  ["scheduler", "/api/pulse/scheduler", "GET"],
  ["mail settings", "/api/pulse/settings", "GET"],
]) {
  const result = await call(path, { method, token: plainKey, body });
  check(`api key blocked: ${name}`, result.status === 403, `got ${result.status}`);
}
const viewerLogin = await login("viewer", "viewer-password");
const viewerKey = await call("/api/me/api-keys", {
  method: "POST", token: viewerLogin.data.token, body: { name: "viewer key" },
});
check("view-only account cannot create keys", viewerKey.status === 403);
const revokeOther = await call(`/api/me/api-keys/${keyCreated.data.id}`, {
  method: "DELETE", token: maya,
});
check("cannot revoke another user's key", revokeOther.status === 404);
const revoked = await call(`/api/me/api-keys/${keyCreated.data.id}`, {
  method: "DELETE", token: demo,
});
check("key revoked", revoked.status === 200);
const keyAfterRevoke = await call("/api/websites", { token: plainKey });
check("revoked key stops working", keyAfterRevoke.status === 401);

// Lockout after repeated wrong codes, on a throwaway enrolled account.
const lockName = `lock-${stamp}`;
const lockCreated = await call("/api/users", {
  method: "POST", token: admin,
  body: { username: lockName, password: "lock-password-1", role: "user" },
});
const lockLogin = await login(lockName, "lock-password-1");
const lockSetup = await call("/api/2fa/setup/initiate", {
  method: "POST", token: lockLogin.data.token, body: {},
});
await call("/api/2fa/setup/confirm", {
  method: "POST", token: lockLogin.data.token,
  body: { code: totp(lockSetup.data.secret) },
});
let lockStatus = 0;
for (let attempt = 0; attempt < 6; attempt += 1) {
  const attemptLogin = await login(lockName, "lock-password-1");
  const wrong = "000000" === totp(lockSetup.data.secret) ? "111111" : "000000";
  const result = await call("/api/2fa/verify", {
    method: "POST",
    body: { partialToken: attemptLogin.data.partialToken, code: wrong },
  });
  lockStatus = result.status;
}
check("repeated wrong codes lock the challenge", lockStatus === 429, `got ${lockStatus}`);
await call(`/api/users/${lockCreated.data.id}`, { method: "DELETE", token: admin });

// SSO exchange, when the local server has a secret configured.
if (process.env.SSO_SECRET) {
  const { SignJWT } = await import("jose").catch(() => ({}));
  if (SignJWT) {
    const ssoToken = await new SignJWT({ username: "demo" })
      .setProtectedHeader({ alg: "HS256" }).setIssuedAt()
      .setExpirationTime("2m")
      .sign(new TextEncoder().encode(process.env.SSO_SECRET));
    const exchanged = await call("/api/auth/sso", {
      method: "POST", body: { token: ssoToken },
    });
    check("sso token exchanges for a session", exchanged.status === 200
      && Boolean(exchanged.data.token));
    const forged = await call("/api/auth/sso", {
      method: "POST", body: { token: `${ssoToken}x` },
    });
    check("forged sso token refused", forged.status === 401);
  } else {
    console.log("note - jose not importable from tests, sso exchange not checked");
  }
} else {
  const unconfigured = await call("/api/auth/sso", {
    method: "POST", body: { token: "not-a-real-token" },
  });
  check("sso without secret says not configured or refuses",
    [400, 401].includes(unconfigured.status));
}

// Telemetry stub and audit trail.
const telemetry = await fetch(`${base}/api/scripts/telemetry`);
const telemetryText = await telemetry.text();
check("telemetry stub is inert", telemetry.status === 200
  && telemetryText.includes("telemetry is off"));
const auditRows = await call("/api/pulse/audit?limit=80", { token: admin });
const actions = new Set((auditRows.data || []).map((row) => row.action));
check("audit log records security actions",
  actions.has("user.create") && actions.has("api-key.create")
  && actions.has("two-factor.reset"));

// Cleanup the temp account.
const deleted = await call(`/api/users/${tempId}`, { method: "DELETE", token: admin });
check("admin deletes user", deleted.status === 200);
const deletedLogin = await login(tempName, "temp-password-1");
check("deleted user cannot sign in", deletedLogin.status === 401);

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log(`Failures: ${failures.join("; ")}`);
  process.exit(1);
}
