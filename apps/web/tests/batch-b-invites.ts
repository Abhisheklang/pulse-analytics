// Batch B checks: invitations, email suppression helpers, share password
// fingerprint and embed snippet. Pure helpers only, no server or database
// needed. Usage: npx tsx tests/batch-b-invites.ts
import {
  embedSnippet, hashInviteToken, inviteExpiry, inviteIsLive, inviteStatus,
  isEmailShape, makeRateLimiter, newInviteToken, normalizeEmail,
  sharePasswordFingerprint,
} from "../src/server/batch-b";

let passed = 0;
const failures: string[] = [];
function check(name: string, condition: boolean, detail = "") {
  if (condition) { passed += 1; console.log(`ok - ${name}`); }
  else { failures.push(name); console.log(`FAIL - ${name} ${detail}`); }
}

// Invite tokens: random, hashed at rest, hash never equals the token.
const tokenA = newInviteToken();
const tokenB = newInviteToken();
check("invite tokens are long and unique", tokenA.length >= 40 && tokenA !== tokenB);
check("token hash is sha256 hex, not the token",
  /^[0-9a-f]{64}$/.test(hashInviteToken(tokenA)) && hashInviteToken(tokenA) !== tokenA);
check("token hash is stable", hashInviteToken(tokenA) === hashInviteToken(tokenA));

// Expiry clamping and status.
const now = Date.parse("2026-12-14T00:00:00.000Z");
check("expiry defaults within 1 to 30 days",
  inviteExpiry(7, now).getTime() === now + 7 * 86400000
  && inviteExpiry(0, now).getTime() === now + 86400000
  && inviteExpiry(90, now).getTime() === now + 30 * 86400000);
const base = { expiresAt: new Date(now + 86400000), acceptedAt: null, revokedAt: null };
check("pending invite is live", inviteStatus(base, now) === "pending" && inviteIsLive(base, now));
check("expired invite is not live",
  inviteStatus({ ...base, expiresAt: new Date(now - 1) }, now) === "expired"
  && !inviteIsLive({ ...base, expiresAt: new Date(now - 1) }, now));
check("accepted invite is not live",
  inviteStatus({ ...base, acceptedAt: new Date(now) }, now) === "accepted"
  && !inviteIsLive({ ...base, acceptedAt: new Date(now) }, now));
check("revoked invite is not live",
  inviteStatus({ ...base, revokedAt: new Date(now) }, now) === "revoked"
  && !inviteIsLive({ ...base, revokedAt: new Date(now) }, now));

// Email normalisation feeds the suppression list, so case and spaces must
// not dodge it.
check("email normalisation", normalizeEmail("  Person@Example.COM ") === "person@example.com");
check("email shape", isEmailShape("a@b.co") && !isEmailShape("a@b") && !isEmailShape("a b@c.co"));

// Share password fingerprint changes with the hash and is null without one,
// which is what revokes tokens and cookies after a password change.
check("fingerprint null without password", sharePasswordFingerprint(null) === null);
check("fingerprint differs per password hash",
  sharePasswordFingerprint("salt:aaa") !== sharePasswordFingerprint("salt:bbb")
  && sharePasswordFingerprint("salt:aaa") === sharePasswordFingerprint("salt:aaa"));

// Embed snippet points at the embed route and strips unsafe slug characters.
const snippet = embedSnippet("https://pulse.example.com/", "my-share");
check("embed snippet", snippet.includes('src="https://pulse.example.com/embed/my-share"')
  && snippet.startsWith("<iframe"));
check("embed snippet sanitises slug",
  embedSnippet("https://x.test", 'a"><script>').includes("/embed/ascript"));

// Rate limiter allows up to the limit, then blocks, then resets.
const limiter = makeRateLimiter(3, 1000);
check("rate limiter allows then blocks",
  limiter.check("k", now) && limiter.check("k", now) && limiter.check("k", now)
  && !limiter.check("k", now));
check("rate limiter resets after window", limiter.check("k", now + 1001));
limiter.clear("k");
check("rate limiter clear", limiter.check("k", now + 1002));

console.log(`${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
