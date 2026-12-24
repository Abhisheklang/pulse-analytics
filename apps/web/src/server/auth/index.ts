import { createHash, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { SignJWT, jwtVerify } from "jose";
import { prisma } from "../db";
import { forbidden, unauthorized } from "../errors";
import { twoFactorStatus } from "../twofactor";
import { sharePasswordFingerprint } from "../batch-b";
import { appSecret } from "../app-secret";
import {
  apiKeyScopeViolation, boardWidgetEntityIds, loginPairLimit,
  type ApiKeyScope,
} from "../auth-policy";

export { apiKeyScopeViolation, boardWidgetEntityIds, loginPairLimit };
export type { ApiKeyScope };

const secret = () => new TextEncoder().encode(appSecret());
export const SESSION_COOKIE = "pulse_token";

export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  const expected = Buffer.from(hash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

function fingerprint(passwordHash: string) {
  return createHash("sha256").update(passwordHash).digest("hex").slice(0, 16);
}

export type SessionUser = {
  id: string; username: string; role: string; displayName: string | null;
  language?: string | null;
  passwordChangeRequired: boolean; twoFactorRequired: boolean;
  twoFactorSetupRequired?: boolean;
};

// How the caller proved who they are. API keys act with the owner's rights
// on data surfaces but are refused on credential and admin surfaces. A
// setup-scoped session belongs to a user who must enrol in two-factor
// sign-in first and can only complete that enrolment.
export type AuthVia = "session" | "api-key";
export type AuthScope = "full" | "setup";

export function publicUser(user: {
  id: string; username: string; role: string; displayName: string | null;
  language?: string | null;
  passwordChangeRequired: boolean; twoFactorRequired: boolean;
}): SessionUser {
  return {
    id: user.id, username: user.username, role: user.role, displayName: user.displayName,
    language: user.language ?? null,
    passwordChangeRequired: user.passwordChangeRequired, twoFactorRequired: user.twoFactorRequired,
  };
}

export async function createToken(
  user: { id: string; username: string; role: string; passwordHash: string },
  options: { scope?: AuthScope; expiresIn?: string } = {},
) {
  return new SignJWT({
    username: user.username, role: user.role, fp: fingerprint(user.passwordHash),
    scope: options.scope || "full",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(options.expiresIn || "30d")
    .sign(secret());
}

// After a correct password, a user with two-factor sign-in on gets this
// short-lived token. It is valid only for the verify step and is never
// accepted as a session anywhere else.
export async function createPartialToken(user: { id: string; passwordHash: string }) {
  return new SignJWT({ kind: "two-factor-partial", fp: fingerprint(user.passwordHash) })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(secret());
}

export async function verifyPartialToken(token: string) {
  try {
    const { payload } = await jwtVerify(token, secret());
    if (payload.kind !== "two-factor-partial" || !payload.sub) return null;
    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || user.deletedAt) return null;
    if (payload.fp !== fingerprint(user.passwordHash)) return null;
    return user;
  } catch {
    return null;
  }
}

function tokenFromRequest(req: Request) {
  const auth = req.headers.get("authorization") || "";
  if (auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  // A personal API key may arrive on its own in its dedicated header,
  // with no bearer <redacted> at all.
  const apiKey = req.headers.get("x-pulse-api-key");
  if (apiKey) return apiKey.trim();
  const cookie = req.headers.get("cookie") || "";
  for (const part of cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE) return decodeURIComponent(rest.join("="));
  }
  return null;
}

export async function getAuthUser(req: Request) {
  const token = tokenFromRequest(req);
  if (!token) return null;
  // Personal API keys carry a recognisable prefix and are stored hashed.
  if (token.startsWith("pulse_")) {
    const keyHash = createHash("sha256").update(token).digest("hex");
    const apiKey = await prisma.apiKey.findUnique({ where: { keyHash }, include: { user: true } });
    if (!apiKey || apiKey.user.deletedAt) return null;
    if (!apiKey.lastUsedAt || Date.now() - apiKey.lastUsedAt.getTime() > 5 * 60 * 1000) {
      await prisma.apiKey.update({ where: { id: apiKey.id }, data: { lastUsedAt: new Date() } })
        .catch((error) => console.error("API key last-used update failed", error));
    }
    return Object.assign(apiKey.user, {
      authVia: "api-key" as AuthVia, authScope: "full" as AuthScope,
      apiKeyScope: (apiKey.scope === "read" ? "read" : "write") as ApiKeyScope,
      apiKeyId: apiKey.id,
    });
  }
  try {
    const { payload } = await jwtVerify(token, secret());
    if (!payload.sub || payload.kind) return null;
    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || user.deletedAt) return null;
    if (payload.fp !== fingerprint(user.passwordHash)) return null;
    return Object.assign(user, {
      authVia: "session" as AuthVia,
      authScope: (payload.scope === "setup" ? "setup" : "full") as AuthScope,
      apiKeyScope: null as ApiKeyScope | null,
      apiKeyId: null as string | null,
    });
  } catch {
    return null;
  }
}

export type AuthUser = NonNullable<Awaited<ReturnType<typeof getAuthUser>>>;

export function assertApiKeyScope(req: Request, user: {
  authVia: AuthVia; apiKeyScope?: ApiKeyScope | null;
}) {
  if (user.authVia !== "api-key") return;
  const violation = apiKeyScopeViolation(
    req.method, new URL(req.url).pathname, user.apiKeyScope,
  );
  if (violation) throw forbidden(violation);
}

export async function requireUser(req: Request, options: {
  allowPasswordChange?: boolean; sessionOnly?: boolean; allowSetup?: boolean;
} = {}) {
  const user = await getAuthUser(req);
  if (!user) throw unauthorized();
  if (options.sessionOnly && user.authVia !== "session") {
    throw forbidden("API keys cannot be used here. Sign in with your account instead.");
  }
  assertApiKeyScope(req, user);
  if (user.authScope === "setup" && !options.allowSetup) {
    throw forbidden("Two-factor setup required");
  }
  // Policy can be switched on after sign-in. A session for a user who must
  // enrol but has not is restricted to setup from that moment.
  if (user.authVia === "session" && !options.allowSetup) {
    const status = await twoFactorStatus(user);
    if (status.required && !status.enabled) {
      throw forbidden("Two-factor setup required");
    }
  }
  if (user.passwordChangeRequired && !options.allowPasswordChange) {
    throw forbidden("Password change required");
  }
  return user;
}

export async function requireAdminUser(req: Request) {
  const user = await requireUser(req, { sessionOnly: true });
  if (user.role !== "admin") throw forbidden("This area is for admins");
  return user;
}

export type OwnedEntity = { id?: string; userId: string | null; teamId: string | null };

export const TEAM_ROLES = ["team-owner", "team-manager", "team-member", "team-view-only"] as const;
export const teamRank = (role: string | null | undefined) =>
  role === "team-owner" ? 4 : role === "team-manager" ? 3 : role === "team-member" ? 2 : role === "team-view-only" ? 1 : 0;

export async function teamRoleOf(userId: string, teamId: string) {
  const membership = await prisma.teamUser.findUnique({
    where: { teamId_userId: { teamId, userId } },
    include: { team: { select: { deletedAt: true } } },
  });
  if (!membership || membership.team.deletedAt) return null;
  return membership.role;
}

export async function memberTeamIds(userId: string) {
  const rows = await prisma.teamUser.findMany({
    where: { userId, team: { deletedAt: null } }, select: { teamId: true },
  });
  return rows.map((r) => r.teamId);
}

// List filter for anything owned by a user or a team: own rows plus rows in
// teams the caller belongs to. Admins see everything.
export async function accessibleWhere(user: { id: string; role: string }) {
  if (user.role === "admin") return {};
  const teamIds = await memberTeamIds(user.id);
  // Guest access is website-scoped: matching on the row id means it can
  // only ever surface that one website, never links, pixels or boards.
  const guestRows = await prisma.websiteGuest.findMany({
    where: { userId: user.id }, select: { websiteId: true },
  });
  const guestIds = guestRows.map((r) => r.websiteId);
  return { OR: [
    { userId: user.id },
    ...(teamIds.length ? [{ teamId: { in: teamIds } }] : []),
    ...(guestIds.length ? [{ id: { in: guestIds } }] : []),
  ] };
}

export async function canViewEntity(user: { id: string; role: string }, entity: OwnedEntity) {
  if (user.role === "admin" || entity.userId === user.id) return true;
  if (entity.teamId && (await teamRoleOf(user.id, entity.teamId)) !== null) return true;
  // Website guests view that one website only. The lookup keys on the
  // website id, so a link, pixel or board id never matches a guest row.
  if (entity.id) {
    const guest = await prisma.websiteGuest.findUnique({
      where: { websiteId_userId: { websiteId: entity.id, userId: user.id } },
      select: { websiteId: true },
    });
    if (guest) return true;
  }
  return false;
}

export async function canUpdateEntity(user: { id: string; role: string }, entity: OwnedEntity) {
  if (user.role === "view-only") return false;
  if (user.role === "admin" || entity.userId === user.id) return true;
  if (entity.teamId) return teamRank(await teamRoleOf(user.id, entity.teamId)) >= 2;
  return false;
}

// Creating under a team needs member rank or above in that team.
export async function canCreateInTeam(user: { id: string; role: string }, teamId: string) {
  if (user.role === "view-only") return false;
  if (user.role === "admin") return true;
  return teamRank(await teamRoleOf(user.id, teamId)) >= 2;
}

export async function getWebsiteForUser(user: { id: string; role: string }, websiteId: string, update = false) {
  const website = await prisma.website.findFirst({ where: { id: websiteId, deletedAt: null } });
  if (!website) return null;
  const allowed = update ? await canUpdateEntity(user, website) : await canViewEntity(user, website);
  return allowed ? website : null;
}

// Share links: a slug is exchanged for a signed token naming one entity.
// The stored share row is re-checked on every request, so deleting the
// share revokes access at once. Share callers are read-only.
export const SHARE_TYPES = { website: 1, link: 2, pixel: 3, board: 4 } as const;
export const SHARE_TOKEN_HEADER = "x-pulse-share-token";
export const SHARE_CONTEXT_HEADER = "x-pulse-share-context";

export type ShareRecord = {
  id: string; entityId: string; name: string; shareType: number; slug: string;
  parameters: unknown; passwordHash: string | null; embeddable: boolean;
  expiresAt: Date | null; createdAt: Date; updatedAt: Date;
};

export async function createShareToken(share: {
  id: string; entityId: string; shareType: number; expiresAt: Date | null;
  passwordHash?: string | null;
}) {
  // The token never outlives the link: expiry caps it below the usual
  // 30 days, and getShareFromRequest re-checks the stored expiry on every
  // request, so shortening a link kills tokens already handed out.
  const cap = Date.now() + 30 * 86400000;
  const expires = share.expiresAt
    ? Math.min(cap, share.expiresAt.getTime()) : cap;
  return new SignJWT({
    shareId: share.id, entityId: share.entityId, shareType: share.shareType,
    kind: "share", pwf: sharePasswordFingerprint(share.passwordHash),
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(share.id)
    .setIssuedAt()
    .setExpirationTime(Math.floor(expires / 1000))
    .sign(secret());
}

export async function getShareFromRequest(req: Request): Promise<ShareRecord | null> {
  const token = req.headers.get(SHARE_TOKEN_HEADER);
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    if (payload.kind !== "share" || typeof payload.shareId !== "string") return null;
    const share = await prisma.share.findUnique({ where: { id: payload.shareId } });
    if (!share) return null;
    if (share.expiresAt && share.expiresAt.getTime() <= Date.now()) return null;
    if (share.entityId !== payload.entityId || share.shareType !== payload.shareType) return null;
    // A password-protected share only accepts tokens minted after the
    // password check, and only while that password is still current.
    if (share.passwordHash
      && payload.pwf !== sharePasswordFingerprint(share.passwordHash)) return null;
    const context = req.headers.get(SHARE_CONTEXT_HEADER);
    if (context && context !== share.slug) return null;
    return share;
  } catch {
    return null;
  }
}

// Board widgets name other entities. Two checks keep a board share from
// becoming a read grant on somebody else's website (website ids are
// public in tracker snippets):
// 1. On board write and share creation, every widget target must be
//    viewable by the caller (assertBoardWidgetsAccessible).
// 2. On share resolution, the board owner must still be able to view the
//    target, so revoking the owner's access revokes the share grant too,
//    and boards saved before check 1 existed grant nothing.
export async function assertBoardWidgetsAccessible(
  user: { id: string; role: string }, parameters: unknown,
) {
  const ids = boardWidgetEntityIds(parameters);
  const check = async (
    kind: "website" | "link" | "pixel", entityId: string,
  ) => {
    const entity = kind === "website"
      ? await prisma.website.findFirst({ where: { id: entityId, deletedAt: null } })
      : kind === "link"
        ? await prisma.link.findFirst({ where: { id: entityId, deletedAt: null } })
        : await prisma.pixel.findFirst({ where: { id: entityId, deletedAt: null } });
    if (!entity || !(await canViewEntity(user, entity))) {
      throw forbidden("A board widget points at a website, link or pixel you cannot view");
    }
  };
  for (const id of ids.website) await check("website", id);
  for (const id of ids.link) await check("link", id);
  for (const id of ids.pixel) await check("pixel", id);
}

async function boardOwnerCanView(
  board: { userId: string | null; teamId: string | null; createdBy: string | null },
  entity: OwnedEntity & { id: string },
) {
  if (board.userId && entity.userId === board.userId) return true;
  if (board.teamId && entity.teamId === board.teamId) return true;
  for (const ownerId of [board.userId, board.createdBy]) {
    if (!ownerId) continue;
    const owner = await prisma.user.findUnique({
      where: { id: ownerId }, select: { id: true, role: true, deletedAt: true },
    });
    if (owner && !owner.deletedAt && await canViewEntity(owner, entity)) return true;
  }
  return false;
}

async function boardShareGrants(
  boardId: string, kind: "website" | "link" | "pixel", entityId: string,
) {
  const board = await prisma.board.findFirst({ where: { id: boardId, deletedAt: null } });
  if (!board) return false;
  if (!boardWidgetEntityIds(board.parameters)[kind].has(entityId)) return false;
  const entity = kind === "website"
    ? await prisma.website.findFirst({ where: { id: entityId, deletedAt: null } })
    : kind === "link"
      ? await prisma.link.findFirst({ where: { id: entityId, deletedAt: null } })
      : await prisma.pixel.findFirst({ where: { id: entityId, deletedAt: null } });
  if (!entity) return false;
  return boardOwnerCanView(board, entity);
}

// A website read is allowed for a website share on that website, or a board
// share whose layout includes a widget for that website and whose owner
// can still view that website.
export async function shareCanViewWebsite(req: Request, websiteId: string) {
  const share = await getShareFromRequest(req);
  if (!share) return false;
  if (share.shareType === SHARE_TYPES.website) return share.entityId === websiteId;
  if (share.shareType === SHARE_TYPES.board) {
    return boardShareGrants(share.entityId, "website", websiteId);
  }
  return false;
}

export async function shareCanViewEntity(
  req: Request, kind: "link" | "pixel" | "board", entityId: string,
) {
  const share = await getShareFromRequest(req);
  if (!share) return false;
  if (share.shareType === SHARE_TYPES[kind] && share.entityId === entityId) return true;
  if (share.shareType === SHARE_TYPES.board && kind !== "board") {
    return boardShareGrants(share.entityId, kind, entityId);
  }
  return false;
}

// Share password cookie: set by the authenticate endpoint after a correct
// password, checked when a share token is requested. Signed, httpOnly and
// bound to the current password fingerprint.
export const sharePasswordCookieName = (shareId: string) =>
  `pulse_share_pw_${shareId.replace(/-/g, "").slice(0, 16)}`;

export async function createSharePasswordCookie(share: {
  id: string; passwordHash: string | null; expiresAt: Date | null;
}) {
  const cap = Date.now() + 7 * 86400000;
  const expires = share.expiresAt ? Math.min(cap, share.expiresAt.getTime()) : cap;
  return new SignJWT({
    kind: "share-password", pwf: sharePasswordFingerprint(share.passwordHash),
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(share.id)
    .setIssuedAt()
    .setExpirationTime(Math.floor(expires / 1000))
    .sign(secret());
}

export async function hasSharePasswordCookie(
  req: Request, share: { id: string; passwordHash: string | null },
) {
  if (!share.passwordHash) return true;
  const cookie = req.headers.get("cookie") || "";
  const name = sharePasswordCookieName(share.id);
  let value: string | null = null;
  for (const part of cookie.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) value = decodeURIComponent(rest.join("="));
  }
  if (!value) return false;
  try {
    const { payload } = await jwtVerify(value, secret());
    return payload.kind === "share-password" && payload.sub === share.id
      && payload.pwf === sharePasswordFingerprint(share.passwordHash);
  } catch {
    return false;
  }
}

// Login throttling. The pair bucket (username and address) is strict.
// When no trusted proxy is configured every caller shares one address,
// so a strict pair bucket would let anyone lock the real user out; in
// that case the limit is far higher and the scrypt cost does the slowing.
// A separate username bucket caps distributed guessing against one
// account without giving one caller a cheap account lockout.
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

export function checkLoginRate(key: string, limit = 20) {
  const now = Date.now();
  if (loginAttempts.size > 10000) {
    for (const [entryKey, entry] of loginAttempts) {
      if (entry.resetAt < now) loginAttempts.delete(entryKey);
    }
    if (loginAttempts.size > 10000) loginAttempts.clear();
  }
  const entry = loginAttempts.get(key);
  if (!entry || entry.resetAt < now) {
    loginAttempts.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return true;
  }
  entry.count += 1;
  return entry.count <= limit;
}

export function clearLoginRate(key: string) {
  loginAttempts.delete(key);
}

// Unknown usernames run the same scrypt work as known ones, so response
// timing does not reveal whether an account exists.
const TIMING_EQUALISER_HASH = `${"0".repeat(32)}:${"0".repeat(128)}`;
export function verifyPasswordTiming(password: string) {
  verifyPassword(password, TIMING_EQUALISER_HASH);
  return false;
}
