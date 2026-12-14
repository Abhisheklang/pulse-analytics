// Batch A checks: shields, install detection, GTM snippet, scroll goal
// and pinned site validation. Pure helpers only, no server or database
// needed. Usage: npx tsx tests/batch-a-shields.ts
import { readFileSync } from "fs";
import path from "path";
import {
  ipMatchesRule, matchesAnyShield, normalizeShieldValue, validateShieldInput,
  type ShieldRule,
} from "../src/server/shields";
import { detectSnippet, gtmSnippet } from "../src/server/install-check";
import { validateScrollGoalInput } from "../src/server/scroll-goals";
import { validatePinnedInput } from "../src/server/pinned-sites";

let passed = 0;
const failures: string[] = [];
function check(name: string, condition: boolean, detail = "") {
  if (condition) { passed += 1; console.log(`ok - ${name}`); }
  else { failures.push(name); console.log(`FAIL - ${name} ${detail}`); }
}
function throws(name: string, fn: () => unknown) {
  try { fn(); check(name, false, "did not throw"); }
  catch { check(name, true); }
}

// IP rules: exact, CIDR, mapped forms, version mismatch.
check("exact ipv4 matches", ipMatchesRule("203.0.113.7", "203.0.113.7"));
check("exact ipv4 does not match neighbour", !ipMatchesRule("203.0.113.8", "203.0.113.7"));
check("cidr /24 matches inside", ipMatchesRule("203.0.113.200", "203.0.113.0/24"));
check("cidr /24 rejects outside", !ipMatchesRule("203.0.114.1", "203.0.113.0/24"));
check("cidr /0 matches any ipv4", ipMatchesRule("198.51.100.9", "0.0.0.0/0"));
check("ipv6 exact matches", ipMatchesRule("2001:db8::1", "2001:db8::1"));
check("ipv6 cidr matches inside", ipMatchesRule("2001:db8:abcd::5", "2001:db8::/32"));
check("ipv6 cidr rejects outside", !ipMatchesRule("2001:db9::5", "2001:db8::/32"));
check("mapped ipv4 unwraps", ipMatchesRule("::ffff:203.0.113.7", "203.0.113.7"));
check("version mismatch never matches", !ipMatchesRule("2001:db8::1", "203.0.113.7"));
check("missing ip never matches", !ipMatchesRule(null, "203.0.113.7"));
check("garbage ip never matches", !ipMatchesRule("not-an-ip", "203.0.113.7"));

// Rule value normalising and validation.
check("ip rule normalised", normalizeShieldValue("ip", " 203.0.113.0/24 ") === "203.0.113.0/24");
throws("bad ip rejected", () => normalizeShieldValue("ip", "999.1.1.1"));
throws("bad cidr prefix rejected", () => normalizeShieldValue("ip", "203.0.113.0/33"));
throws("bad hostname rejected", () => normalizeShieldValue("hostname", "not a host"));
check("hostname lowercased, scheme stripped",
  normalizeShieldValue("hostname", "https://Staging.Example.com/x") === "staging.example.com");
check("wildcard hostname kept", normalizeShieldValue("hostname", "*.example.com") === "*.example.com");
check("country uppercased", normalizeShieldValue("country", "in") === "IN");
throws("country name rejected", () => normalizeShieldValue("country", "India"));
check("page path from full url",
  normalizeShieldValue("page", "https://example.com/admin/users?x=1") === "/admin/users");
check("page path gains leading slash", normalizeShieldValue("page", "admin") === "/admin");
throws("unknown kind rejected", () => validateShieldInput({ kind: "ua", value: "x" }));
throws("empty value rejected", () => validateShieldInput({ kind: "ip", value: " " }));

// Matching across kinds.
const rules: ShieldRule[] = [
  { id: "1", kind: "hostname", value: "*.example.com", note: null, createdAt: "" },
  { id: "2", kind: "country", value: "IN", note: null, createdAt: "" },
  { id: "3", kind: "page", value: "/admin", note: null, createdAt: "" },
];
check("wildcard hostname matches subdomain",
  matchesAnyShield(rules, { hostname: "staging.example.com" })?.id === "1");
check("wildcard hostname skips bare domain",
  matchesAnyShield(rules, { hostname: "example.com" }) === null);
check("country matches case-insensitively",
  matchesAnyShield(rules, { country: "in" })?.id === "2");
check("page prefix matches child", matchesAnyShield(rules, { path: "/admin/users" })?.id === "3");
check("page prefix skips lookalike", matchesAnyShield(rules, { path: "/administrator" }) === null);
check("unrelated visit passes",
  matchesAnyShield(rules, { ip: "198.51.100.1", hostname: "other.test", country: "DE", path: "/" }) === null);

// Install detection.
const siteId = "123e4567-e89b-12d3-a456-426614174000";
const goodPage = `<html><head><script defer src="https://pulse.example.com/script.js" data-website-id="${siteId}"></script></head></html>`;
check("snippet detected with matching id",
  detectSnippet(goodPage, siteId).websiteIdMatches);
const wrongPage = goodPage.replace(siteId, "123e4567-e89b-12d3-a456-426614174999");
const wrong = detectSnippet(wrongPage, siteId);
check("wrong website id reported", wrong.scriptFound && !wrong.websiteIdMatches && Boolean(wrong.otherWebsiteId));
check("gtm container detected",
  detectSnippet('<script src="https://www.googletagmanager.com/gtm.js?id=GTM-XXXX"></script>', siteId).gtmFound);
check("plain page finds nothing",
  !detectSnippet("<html><body>hello</body></html>", siteId).scriptFound);

// GTM snippet carries the id, the origin and the hash option.
const gtm = gtmSnippet("https://pulse.example.com/", siteId, { hashRouting: true });
check("gtm tag has script and id",
  gtm.tag.includes("https://pulse.example.com/script.js") && gtm.tag.includes(siteId));
check("gtm tag has hash routing when asked", gtm.tag.includes('data-hash-routing="true"'));
check("gtm tag omits hash routing by default",
  !gtmSnippet("https://pulse.example.com", siteId).tag.includes("data-hash-routing"));
check("gtm steps present", gtm.steps.length >= 5);

// Scroll goal validation.
check("scroll goal defaults its name",
  validateScrollGoalInput({ depth: 75 }).name === "Scrolled 75%");
check("scroll goal path normalised",
  validateScrollGoalInput({ depth: 50, pathPrefix: "blog" }).pathPrefix === "/blog");
throws("scroll depth over 100 rejected", () => validateScrollGoalInput({ depth: 101 }));
throws("scroll depth zero rejected", () => validateScrollGoalInput({ depth: 0 }));

// Pinned sites validation.
check("pinned ids deduped",
  validatePinnedInput([siteId, siteId]).length === 1);
throws("pinned non-uuid rejected", () => validatePinnedInput(["../../etc"]));
throws("pinned non-list rejected", () => validatePinnedInput(siteId));

// Tracker hash routing is opt-in and deduped through the shared handler.
const tracker = readFileSync(path.join(__dirname, "../public/script.js"), "utf8");
check("tracker hash routing opt-in",
  tracker.includes('data-hash-routing') && tracker.includes('"hashchange"'));
check("tracker dedupes on last url", tracker.includes("location.href === lastUrl"));

console.log(`${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
