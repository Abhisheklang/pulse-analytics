import {
  createCipheriv, createDecipheriv, createHash, createHmac,
  randomBytes, timingSafeEqual,
} from "crypto";
import { prisma } from "./db";
import { ApiError } from "./errors";

// Two-factor sign-in with authenticator codes (TOTP, RFC 6238): 30 second
// steps, 6 digits, SHA-1, one step of clock drift either way. Secrets are
// encrypted at rest with a key derived from APP_SECRET. Backup codes are
// stored hashed and each works once. Accepted codes are recorded by their
// time counter so the same code cannot be replayed inside its window.

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buffer: Buffer) {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32[(value << (5 - bits)) & 31];
  return output;
}

export function base32Decode(text: string) {
  const clean = text.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    value = (value << 5) | BASE32.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function totpCode(secretBase32: string, counter: number) {
  const key = base32Decode(secretBase32);
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", key).update(message).digest();
  const offset = digest[digest.length - 1] & 15;
  const binary = ((digest[offset] & 127) << 24)
    | ((digest[offset + 1] & 255) << 16)
    | ((digest[offset + 2] & 255) << 8)
    | (digest[offset + 3] & 255);
  return String(binary % 1_000_000).padStart(6, "0");
}

function encryptionKey() {
  const value = process.env.APP_SECRET;
  if (process.env.NODE_ENV === "production" && (!value || value.length < 32)) {
    throw new Error("APP_SECRET must be set to a long random value in production");
  }
  return createHash("sha256")
    .update(`pulse-two-factor:${value || "pulse-development-secret"}`)
    .digest();
}

export function encryptSecret(secret: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const body = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"),
    body.toString("base64")].join(":");
}

export function decryptSecret(stored: string) {
  const [, iv, tag, body] = stored.split(":");
  const decipher = createDecipheriv(
    "aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(body, "base64")), decipher.final(),
  ]).toString("utf8");
}

export function hashBackupCode(code: string) {
  return createHash("sha256")
    .update(code.toUpperCase().replace(/[^A-Z0-9]/g, "")).digest("hex");
}

export function makeBackupCodes(count = 8) {
  return Array.from({ length: count }, () => {
    const raw = base32Encode(randomBytes(5)).slice(0, 8);
    return `${raw.slice(0, 4)}-${raw.slice(4)}`;
  });
}

export const GLOBAL_TWO_FACTOR_KEY = "two_factor_required_global";

export async function globalTwoFactorRequired() {
  const row = await prisma.appSetting.findUnique({ where: { key: GLOBAL_TWO_FACTOR_KEY } });
  return row?.value === "true";
}

// A user must enrol when any of these says so: the instance-wide policy,
// their own account flag, or a team they belong to.
export async function twoFactorRequirement(user: { id: string; twoFactorRequired: boolean }) {
  const [global, teams] = await Promise.all([
    globalTwoFactorRequired(),
    prisma.teamUser.findMany({
      where: { userId: user.id, team: { deletedAt: null, twoFactorRequired: true } },
      select: { team: { select: { name: true } } },
    }),
  ]);
  const sources: string[] = [];
  if (global) sources.push("the instance-wide policy");
  if (user.twoFactorRequired) sources.push("your account setting");
  for (const row of teams) sources.push(`the ${row.team.name} team`);
  return { required: sources.length > 0, sources };
}

export async function twoFactorStatus(user: { id: string; twoFactorRequired: boolean }) {
  const [record, requirement, backupLeft] = await Promise.all([
    prisma.twoFactorAuth.findUnique({ where: { userId: user.id } }),
    twoFactorRequirement(user),
    prisma.twoFactorBackupCode.count({ where: { userId: user.id, usedAt: null } }),
  ]);
  return {
    enabled: Boolean(record?.enabled),
    pending: Boolean(record?.pendingSecretEncrypted),
    required: requirement.required,
    requiredBy: requirement.sources,
    backupCodesLeft: backupLeft,
    confirmedAt: record?.confirmedAt?.toISOString() || null,
  };
}

const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;

async function assertNotLocked(userId: string) {
  const row = await prisma.twoFactorRateLimit.findUnique({ where: { userId } });
  if (row?.lockedUntil && row.lockedUntil > new Date()) {
    const minutes = Math.max(1, Math.ceil((row.lockedUntil.getTime() - Date.now()) / 60000));
    throw new ApiError(429, "rate-limited",
      `Too many incorrect codes. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`);
  }
}

async function recordFailure(userId: string) {
  const row = await prisma.twoFactorRateLimit.upsert({
    where: { userId },
    create: { userId, failures: 1 },
    update: { failures: { increment: 1 } },
  });
  if (row.failures >= MAX_FAILURES) {
    await prisma.twoFactorRateLimit.update({
      where: { userId },
      data: { failures: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60000) },
    });
    throw new ApiError(429, "rate-limited",
      `Too many incorrect codes. Two-factor sign-in is locked for ${LOCK_MINUTES} minutes.`);
  }
}

async function clearFailures(userId: string) {
  await prisma.twoFactorRateLimit.upsert({
    where: { userId },
    create: { userId, failures: 0, lockedUntil: null },
    update: { failures: 0, lockedUntil: null },
  }).catch(() => undefined);
}

// Checks a 6 digit code against a secret. Returns the matched time counter,
// or null. The caller records the counter to block replay.
export function matchTotp(secretBase32: string, code: string) {
  const clean = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(clean)) return null;
  const counter = Math.floor(Date.now() / 30000);
  for (const drift of [-1, 0, 1]) {
    const expected = totpCode(secretBase32, counter + drift);
    if (timingSafeEqual(Buffer.from(expected), Buffer.from(clean))) {
      return counter + drift;
    }
  }
  return null;
}

// Verifies a code (authenticator or backup) for an enrolled user, with
// replay prevention and lockout. Throws with a plain message on failure.
export async function verifyTwoFactorCode(userId: string, code: string) {
  await assertNotLocked(userId);
  const record = await prisma.twoFactorAuth.findUnique({ where: { userId } });
  if (!record?.enabled || !record.secretEncrypted) {
    throw new ApiError(400, "bad-request", "Two-factor sign-in is not set up for this account");
  }
  const clean = code.trim();
  if (/^\d{6}$/.test(clean.replace(/\s/g, ""))) {
    const counter = matchTotp(decryptSecret(record.secretEncrypted), clean);
    if (counter === null) {
      await recordFailure(userId);
      throw new ApiError(401, "unauthorized", "That code is not correct. Check the time on your device and try the next code.");
    }
    try {
      await prisma.twoFactorOtpUsed.create({
        data: { userId, counter: BigInt(counter) },
      });
    } catch {
      throw new ApiError(401, "unauthorized", "That code has already been used. Wait for the next code.");
    }
    await clearFailures(userId);
    return { method: "totp" as const };
  }
  const backup = await prisma.twoFactorBackupCode.findFirst({
    where: { userId, codeHash: hashBackupCode(clean), usedAt: null },
  });
  if (!backup) {
    await recordFailure(userId);
    throw new ApiError(401, "unauthorized", "That code is not correct.");
  }
  await prisma.twoFactorBackupCode.update({
    where: { id: backup.id }, data: { usedAt: new Date() },
  });
  await clearFailures(userId);
  return { method: "backup" as const };
}

export async function clearTwoFactor(userId: string) {
  await prisma.$transaction([
    prisma.twoFactorAuth.deleteMany({ where: { userId } }),
    prisma.twoFactorBackupCode.deleteMany({ where: { userId } }),
    prisma.twoFactorOtpUsed.deleteMany({ where: { userId } }),
    prisma.twoFactorRateLimit.deleteMany({ where: { userId } }),
  ]);
}
