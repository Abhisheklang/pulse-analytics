// Lane A security regression checks: SQL sandbox, board widget ids,
// API key scope fencing, team access codes, trusted-proxy client IP,
// APP_SECRET placeholder rejection, login throttling limits and SAML
// assertion checks with replay protection. No server or database needed.
// Usage: npx tsx tests/security-lane-a.ts
process.env.APP_SECRET = "lane-a-test-secret-value-0123456789abcdef";

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSandboxSql, SqlSandboxError } from "../src/server/sql-sandbox";
import { isKnownPlaceholderSecret } from "../src/server/app-secret";
import {
  clientIpFromHeaders, isStrongAccessCode, makeRateLimiter, ownColumn,
} from "../src/server/batch-b";
import {
  apiKeyScopeViolation, boardWidgetEntityIds, loginPairLimit,
} from "../src/server/auth-policy";
import { claimSamlAssertion, registerSamlRequest, verifySamlResponse } from "../src/server/saml";
import { periodDays } from "../src/server/period";

let passed = 0;
const failures: string[] = [];
function check(name: string, condition: boolean, detail = "") {
  if (condition) { passed += 1; console.log(`ok - ${name}`); }
  else { failures.push(name); console.log(`FAIL - ${name} ${detail}`); }
}
function sqlBlocked(name: string, sql: string) {
  try {
    const built = buildSandboxSql(sql);
    check(name, false, `built: ${built.text}`);
  } catch (error) {
    check(name, error instanceof SqlSandboxError, String(error));
  }
}

// --- SQL sandbox: legitimate queries keep working -----------------------
const legit = buildSandboxSql(
  "SELECT path, count(*) AS views FROM pageviews GROUP BY path ORDER BY views DESC LIMIT 20",
);
check("sql legit pageviews query builds",
  legit.text.includes("FROM (SELECT url_path AS path")
  && legit.text.includes("website_id = $1::uuid")
  && legit.text.endsWith("LIMIT 20 OFFSET 0"), legit.text);
check("sql legit sessions query builds",
  buildSandboxSql("SELECT country, count(*) AS sessions FROM sessions GROUP BY country ORDER BY sessions DESC LIMIT 20")
    .text.includes("FROM session WHERE website_id = $1::uuid"));
check("sql legit events query builds",
  buildSandboxSql("SELECT event_name, count(*) AS events FROM events GROUP BY event_name")
    .text.includes("event_type = 2"));
const filtered = buildSandboxSql(
  "SELECT path FROM pageviews WHERE referrer_domain = 'google.com' AND path LIKE '/blog/%' LIMIT 9999",
);
check("sql literals are parameters, limit clamped",
  filtered.values[0] === "google.com" && filtered.values[1] === "/blog/%"
  && filtered.text.includes("LIMIT 500") && !filtered.text.includes("google.com"),
  filtered.text);
check("sql distinct count builds",
  buildSandboxSql("SELECT count(DISTINCT hostname) AS hosts FROM pageviews")
    .text.includes("count(DISTINCT hostname)"));

// --- SQL tool: only scoped analytics queries are allowed ----------
sqlBlocked("sql join to other table blocked",
  'SELECT u.username, u.password_hash FROM pageviews, "user" u LIMIT 500');
sqlBlocked("sql join without quotes blocked",
  "SELECT username FROM pageviews, user LIMIT 500");
sqlBlocked("sql join keyword blocked",
  "SELECT path FROM pageviews JOIN session ON true");
sqlBlocked("sql subquery blocked",
  "SELECT path FROM pageviews WHERE path IN (SELECT slug FROM share)");
sqlBlocked("sql union blocked",
  "SELECT path FROM pageviews UNION SELECT slug FROM share");
sqlBlocked("sql CTE blocked",
  "WITH x AS (SELECT slug FROM share) SELECT path FROM pageviews");
sqlBlocked("sql comment blocked",
  "SELECT path FROM pageviews -- comment");
sqlBlocked("sql block comment blocked",
  "SELECT path /* x */ FROM pageviews");
sqlBlocked("sql other table blocked",
  "SELECT key_hash FROM api_key");
sqlBlocked("sql qualified column blocked",
  "SELECT pageviews.path FROM pageviews");
sqlBlocked("sql function call blocked",
  "SELECT pg_sleep(5) FROM pageviews");
sqlBlocked("sql unknown column blocked",
  "SELECT password_hash FROM pageviews");
sqlBlocked("sql second statement blocked",
  "SELECT path FROM pageviews; SELECT slug FROM share");
sqlBlocked("sql column-to-column comparison blocked",
  "SELECT path FROM pageviews WHERE path = hostname");
sqlBlocked("sql case expression blocked",
  "SELECT CASE WHEN true THEN path END FROM pageviews");

// --- Board widget ids ----------------------------------------------------
const widgetIds = boardWidgetEntityIds({
  rows: [{ columns: [
    { widget: { entityType: "website", entityId: "site-1" } },
    { widget: { entityType: "link", entityId: "link-1" } },
    { widget: { entityType: "pixel", entityId: "pixel-1" } },
    { widget: null },
  ] }],
});
check("board widget ids collected by kind",
  widgetIds.website.has("site-1") && widgetIds.link.has("link-1")
  && widgetIds.pixel.has("pixel-1"));

// --- API key scope fencing ----------------------------------------------
check("write key cannot transfer a website",
  apiKeyScopeViolation("POST", "/api/websites/abc/transfer", "write") !== null);
check("write key cannot change team roles",
  apiKeyScopeViolation("POST", "/api/teams/abc/users/def", "write") !== null);
check("write key cannot join a team",
  apiKeyScopeViolation("POST", "/api/teams/join", "write") !== null);
check("write key cannot erase visitor data",
  apiKeyScopeViolation("POST", "/api/pulse/websites/abc/privacy/visitor/erase", "write") !== null);
check("write key cannot manage shares",
  apiKeyScopeViolation("POST", "/api/websites/abc/shares", "write") !== null);
check("write key cannot manage deploy tokens",
  apiKeyScopeViolation("GET", "/api/pulse/websites/abc/deploy-token", "write") !== null);
check("write key cannot delete a website",
  apiKeyScopeViolation("DELETE", "/api/websites/abc", "write") !== null);
check("write key keeps website data writes",
  apiKeyScopeViolation("POST", "/api/websites/abc/annotations", "write") === null);
check("write key keeps analytics reads",
  apiKeyScopeViolation("GET", "/api/websites/abc/stats", "write") === null);
check("read key cannot write",
  apiKeyScopeViolation("POST", "/api/websites/abc/annotations", "read") !== null);
check("read key cannot open teams",
  apiKeyScopeViolation("GET", "/api/teams", "read") !== null);

// --- Team access codes ----------------------------------------------------
check("short access code rejected", !isStrongAccessCode("abcd"));
check("letters-only access code rejected", !isStrongAccessCode("abcdefghijkl"));
check("repeated access code rejected", !isStrongAccessCode("a1a1a1a1a1a1"));
check("strong access code accepted", isStrongAccessCode("northwind-2026-team"));

// --- Trusted proxy client IP ----------------------------------------------
delete process.env.CLIENT_IP_HEADER;
delete process.env.TRUSTED_PROXIES;
check("forwarded header ignored without trusted proxy",
  clientIpFromHeaders(new Headers({ "x-forwarded-for": "203.0.113.9" })) === "unknown");
process.env.CLIENT_IP_HEADER = "x-real-ip";
check("configured client ip header is the only source",
  clientIpFromHeaders(new Headers({
    "x-forwarded-for": "203.0.113.9", "x-real-ip": "198.51.100.7",
  })) === "198.51.100.7");
check("missing configured header does not fall back to forwarded",
  clientIpFromHeaders(new Headers({ "x-forwarded-for": "203.0.113.9" })) === "unknown");
delete process.env.CLIENT_IP_HEADER;

// --- Rate limiter ----------------------------------------------------------
const limiter = makeRateLimiter(3, 60000);
check("rate limiter allows then blocks",
  limiter.check("k") && limiter.check("k") && limiter.check("k") && !limiter.check("k"));

// --- APP_SECRET placeholder -------------------------------------------------
check("example placeholder secret recognised",
  isKnownPlaceholderSecret("replace-with-a-long-random-value"));
check("random secret not a placeholder",
  !isKnownPlaceholderSecret("9f2c1ab4e5d6478890abcdef1234567890"));

// --- Login throttling --------------------------------------------------------
check("shared-address login limit protects the account", loginPairLimit("127.0.0.1") === 100);
check("known-address login limit is strict", loginPairLimit("203.0.113.9") === 20);

// --- Prototype-key column lookups -------------------------------------------
check("constructor is not a column",
  ownColumn({ path: "e.url_path" }, "constructor") === undefined);
check("real column still resolves",
  ownColumn({ path: "e.url_path" }, "path") === "e.url_path");

// --- Period parsing ------------------------------------------------------------
check("period days default set includes 1",
  periodDays(new URLSearchParams("days=1")) === 1);
check("period days restricted set excludes 1",
  periodDays(new URLSearchParams("days=1"), 30, [7, 30, 90]) === 30);

// --- SAML -----------------------------------------------------------------------
function samlFixture() {
  const dir = mkdtempSync(join(tmpdir(), "pulse-saml-test-"));
  execFileSync("openssl", [
    "req", "-x509", "-newkey", "rsa:2048",
    "-keyout", join(dir, "key.pem"), "-out", join(dir, "cert.pem"),
    "-days", "3650", "-nodes", "-subj", "/CN=pulse-test-idp",
  ], { stdio: "ignore" });
  return {
    key: readFileSync(join(dir, "key.pem"), "utf8"),
    cert: readFileSync(join(dir, "cert.pem"), "utf8"),
  };
}

function signedAssertion(
  key: string, overrides: Record<string, string> = {},
) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { SignedXml } = require("xml-crypto") as typeof import("xml-crypto");
  const now = new Date();
  const later = new Date(now.getTime() + 5 * 60000);
  const assertionId = overrides.assertionId || "_assertion-1";
  const audience = overrides.audience === undefined
    ? "<saml:AudienceRestriction><saml:Audience>https://pulse.example.com/api/auth/saml/metadata</saml:Audience></saml:AudienceRestriction>"
    : overrides.audience;
  const conditions = overrides.conditions === undefined
    ? `<saml:Conditions NotBefore="${now.toISOString()}" NotOnOrAfter="${later.toISOString()}">${audience}</saml:Conditions>`
    : overrides.conditions;
  const recipient = overrides.recipient === undefined
    ? "https://pulse.example.com/api/auth/saml/acs" : overrides.recipient;
  const issuer = overrides.issuer === undefined
    ? "<saml:Issuer>https://idp.example.com</saml:Issuer>" : overrides.issuer;
  const xml = `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_response-1" Version="2.0" IssueInstant="${now.toISOString()}">`
    + `<saml:Assertion ID="${assertionId}" Version="2.0" IssueInstant="${now.toISOString()}">`
    + issuer
    + `<saml:Subject><saml:NameID>person@example.com</saml:NameID>`
    + `<saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer">`
    + `<saml:SubjectConfirmationData NotOnOrAfter="${later.toISOString()}" Recipient="${recipient}"/>`
    + `</saml:SubjectConfirmation></saml:Subject>`
    + conditions
    + `</saml:Assertion></samlp:Response>`;
  const sig = new SignedXml({ privateKey: key });
  sig.addReference({
    xpath: "//*[local-name(.)='Assertion']",
    transforms: [
      "http://www.w3.org/2000/09/xmldsig#enveloped-signature",
      "http://www.w3.org/2001/10/xml-exc-c14n#",
    ],
    digestAlgorithm: "http://www.w3.org/2001/04/xmlenc#sha256",
  });
  sig.signatureAlgorithm = "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256";
  sig.canonicalizationAlgorithm = "http://www.w3.org/2001/10/xml-exc-c14n#";
  sig.computeSignature(xml, {
    location: { reference: "//*[local-name(.)='Issuer']", action: "after" },
  });
  return sig.getSignedXml();
}

try {
  const { key, cert } = samlFixture();
  const args = {
    certificate: cert,
    idpEntityId: "https://idp.example.com",
    spEntityId: "https://pulse.example.com/api/auth/saml/metadata",
    acsUrl: "https://pulse.example.com/api/auth/saml/acs",
  };
  const verified = verifySamlResponse({ xml: signedAssertion(key), ...args });
  check("saml complete assertion verifies",
    verified.email === "person@example.com" && verified.assertionId === "_assertion-1");
  check("saml assertion claims once",
    claimSamlAssertion(verified.assertionId, verified.expiresAt, verified.inResponseTo));
  check("saml assertion replay refused",
    !claimSamlAssertion(verified.assertionId, verified.expiresAt, verified.inResponseTo));

  const samlBlocked = (name: string, overrides: Record<string, string>) => {
    try {
      verifySamlResponse({ xml: signedAssertion(key, overrides), ...args });
      check(name, false, "verified");
    } catch {
      check(name, true);
    }
  };
  samlBlocked("saml missing audience refused", { audience: "", assertionId: "_a2" });
  samlBlocked("saml wrong audience refused", {
    audience: "<saml:AudienceRestriction><saml:Audience>https://other.example.com</saml:Audience></saml:AudienceRestriction>",
    assertionId: "_a3",
  });
  samlBlocked("saml missing conditions refused", { conditions: "", assertionId: "_a4" });
  samlBlocked("saml missing issuer refused", { issuer: "", assertionId: "_a5" });
  samlBlocked("saml wrong recipient refused", {
    recipient: "https://other.example.com/acs", assertionId: "_a6",
  });
  samlBlocked("saml expired assertion refused", {
    conditions: `<saml:Conditions NotOnOrAfter="${new Date(Date.now() - 3600000).toISOString()}"><saml:AudienceRestriction><saml:Audience>https://pulse.example.com/api/auth/saml/metadata</saml:Audience></saml:AudienceRestriction></saml:Conditions>`,
    assertionId: "_a7",
  });

  registerSamlRequest("_request-1");
  check("saml unknown InResponseTo refused",
    !claimSamlAssertion("_a8", Date.now() + 60000, "_never-issued"));
  check("saml known InResponseTo accepted once",
    claimSamlAssertion("_a9", Date.now() + 60000, "_request-1")
    && !claimSamlAssertion("_a10", Date.now() + 60000, "_request-1"));
} catch (error) {
  check("saml fixture available (openssl)", false, String(error));
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
