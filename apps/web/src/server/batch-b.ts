import { createHash, randomBytes } from "crypto";

// Pure helpers for batch B (invitations, email log, share password, embed).
// No database or framework imports, so tests can load this file directly.

export const INVITE_ROLES = [
  "team-owner", "team-manager", "team-member", "team-view-only", "guest",
] as const;
export type InviteRole = (typeof INVITE_ROLES)[number];

export function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

export function isEmailShape(value: string) {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalizeEmail(value));
}

// Invite tokens are random and only their hash is stored, the same way API
// keys are kept. A database leak does not hand out working invite links.
export function newInviteToken() {
  return randomBytes(32).toString("base64url");
}

export function hashInviteToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function inviteExpiry(days: number, now = Date.now()) {
  const clamped = Math.min(30, Math.max(1, Number.isFinite(days) ? Math.floor(days) : 7));
  return new Date(now + clamped * 86400000);
}

export function inviteStatus(
  invite: { expiresAt: Date; acceptedAt: Date | null; revokedAt: Date | null },
  now = Date.now(),
) {
  if (invite.acceptedAt) return "accepted";
  if (invite.revokedAt) return "revoked";
  if (invite.expiresAt.getTime() <= now) return "expired";
  return "pending";
}

export function inviteIsLive(
  invite: { expiresAt: Date; acceptedAt: Date | null; revokedAt: Date | null },
  now = Date.now(),
) {
  return inviteStatus(invite, now) === "pending";
}

// Short fingerprint of a stored share password hash. Share tokens and the
// password cookie carry it, so changing or clearing the password revokes
// access that was granted under the old one.
export function sharePasswordFingerprint(passwordHash: string | null | undefined) {
  if (!passwordHash) return null;
  return createHash("sha256").update(passwordHash).digest("hex").slice(0, 16);
}

export function embedSnippet(origin: string, slug: string) {
  const base = origin.replace(/\/+$/, "");
  const safeSlug = slug.replace(/[^a-zA-Z0-9_-]/g, "");
  return `<iframe src="${base}/embed/${safeSlug}" width="100%" height="720" `
    + `style="border:0" loading="lazy" title="Pulse dashboard"></iframe>`;
}

// Small in-memory limiter for public endpoints (share password, invite
// accept). Per process, like the login limiter in server/auth.
export function makeRateLimiter(limit: number, windowMs: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return {
    check(key: string, now = Date.now()) {
      if (hits.size > 10000) {
        for (const [entryKey, entry] of hits) {
          if (entry.resetAt <= now) hits.delete(entryKey);
        }
        if (hits.size > 10000) hits.clear();
      }
      const entry = hits.get(key);
      if (!entry || entry.resetAt <= now) {
        hits.set(key, { count: 1, resetAt: now + windowMs });
        return true;
      }
      entry.count += 1;
      return entry.count <= limit;
    },
    clear(key: string) {
      hits.delete(key);
    },
  };
}

// Forwarded address headers are only believed when the operator says a
// trusted proxy sets them. CLIENT_IP_HEADER names the one header that
// proxy sets, and then only that header is read: falling back to
// x-forwarded-for would let callers spoof the rate-limit key whenever
// the proxy leaves a caller-supplied forwarded header in place.
export function clientIpFromHeaders(headers: Headers) {
  const header = process.env.CLIENT_IP_HEADER;
  if (header) {
    const value = headers.get(header);
    return value ? value.split(",")[0].trim().slice(0, 64) : "unknown";
  }
  if (process.env.TRUSTED_PROXIES === "true") {
    const forwarded = headers.get("x-forwarded-for") || headers.get("x-real-ip");
    if (forwarded) return forwarded.split(",")[0].trim().slice(0, 64);
  }
  return "unknown";
}

// Team access codes grant update rights, so a user-chosen code needs
// real entropy: at least 12 characters with letters and digits, or the
// generated random code. Existing shorter codes keep working for join
// until a manager rotates them; they cannot be set again.
export function isStrongAccessCode(code: string) {
  return code.length >= 12 && code.length <= 60
    && /[A-Za-z]/.test(code) && /[0-9]/.test(code)
    && new Set(code).size >= 6;
}

// Column allowlists are looked up by caller-supplied names. A plain
// record lookup returns inherited values for names like "constructor",
// which would interpolate function text into SQL and 500 instead of a
// clean 400, so every lookup goes through ownColumn.
export function ownColumn(
  table: Record<string, string>, key: string,
): string | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined;
}
