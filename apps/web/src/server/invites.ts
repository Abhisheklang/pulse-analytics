import { prisma } from "./db";
import { badRequest, forbidden, notFound } from "./errors";
import { canUpdateEntity, hashPassword, teamRank, teamRoleOf } from "./auth";
import { sendLoggedEmail } from "./email-log";
import { mailDate, mt, resolveMailLocale } from "./mail-i18n";
import {
  hashInviteToken, inviteExpiry, inviteIsLive, inviteStatus, isEmailShape,
  newInviteToken, normalizeEmail, type InviteRole,
} from "./batch-b";

// Email invitations to a team, or as a website guest.
//
// Honest scope notes:
// - Pulse accounts have no email field, so the invite email is only the
//   delivery address. Holding the one-time token is what proves the invite,
//   and accepting while signed in binds it to that account.
// - A team role joins through the existing TeamUser table and sees what any
//   member of that team sees.
// - A guest does NOT join the team. Accepting creates a WebsiteGuest row for
//   the one website, so other websites in the team stay hidden. A new guest
//   account is created with the view-only account role.

export type InviteRow = {
  id: string; email: string; language?: string | null; role: string;
  teamId: string | null; websiteId: string | null;
  expiresAt: Date; acceptedAt: Date | null; revokedAt: Date | null;
  createdAt: Date;
  team?: { name: string } | null;
  website?: { name: string } | null;
};

export function inviteShape(invite: InviteRow) {
  return {
    id: invite.id,
    email: invite.email,
    language: invite.language ?? null,
    role: invite.role,
    teamId: invite.teamId,
    teamName: invite.team?.name ?? null,
    websiteId: invite.websiteId,
    websiteName: invite.website?.name ?? null,
    status: inviteStatus(invite),
    expiresAt: invite.expiresAt.toISOString(),
    acceptedAt: invite.acceptedAt?.toISOString() ?? null,
    createdAt: invite.createdAt.toISOString(),
  };
}

const inviteInclude = {
  team: { select: { name: true } },
  website: { select: { name: true } },
} as const;

// Who may invite into this scope, and at what rank. Team invites and team
// website guests need a team manager or owner. A guest invite to a website
// with no team needs someone who can update that website.
export async function assertCanInvite(
  user: { id: string; role: string },
  scope: { teamId?: string | null; websiteId?: string | null; role: InviteRole },
) {
  if (user.role === "view-only") throw forbidden("View-only accounts cannot send invitations");
  let actorRank = 4;
  if (scope.teamId) {
    const team = await prisma.team.findFirst({
      where: { id: scope.teamId, deletedAt: null }, select: { id: true },
    });
    if (!team) throw notFound("Team not found");
    const role = user.role === "admin" ? "team-owner" : await teamRoleOf(user.id, scope.teamId);
    if (!role) throw notFound("Team not found");
    actorRank = teamRank(role);
    if (actorRank < 3) throw forbidden("Inviting people needs a team manager or owner");
  }
  if (scope.websiteId) {
    const website = await prisma.website.findFirst({
      where: { id: scope.websiteId, deletedAt: null },
    });
    if (!website) throw notFound("Website not found");
    if (scope.teamId && website.teamId !== scope.teamId) {
      throw badRequest("That website is not in this team");
    }
    if (!scope.teamId && !(await canUpdateEntity(user, website))) {
      throw notFound("Website not found");
    }
  }
  if (scope.role !== "guest" && user.role !== "admin" && teamRank(scope.role) > actorRank) {
    throw forbidden("You cannot invite someone into a role above your own");
  }
}

export async function createInvite(
  user: { id: string; role: string },
  input: {
    email: string; role: InviteRole;
    teamId?: string | null; websiteId?: string | null;
    expiresInDays?: number; origin: string; language?: string | null;
  },
) {
  const email = normalizeEmail(input.email);
  if (!isEmailShape(email)) throw badRequest("That email address does not look right");
  if (input.role === "guest" && !input.websiteId) {
    throw badRequest("A guest invitation needs a website");
  }
  if (input.role !== "guest" && !input.teamId) {
    throw badRequest("A team invitation needs a team");
  }
  await assertCanInvite(user, input);

  // One pending invite per address and scope: a fresh invite replaces it.
  await prisma.teamInvite.updateMany({
    where: {
      email, teamId: input.teamId ?? null, websiteId: input.websiteId ?? null,
      acceptedAt: null, revokedAt: null,
    },
    data: { revokedAt: new Date() },
  });

  const token = newInviteToken();
  const invite = await prisma.teamInvite.create({
    data: {
      email,
      language: input.language ? resolveMailLocale(input.language) : null,
      tokenHash: hashInviteToken(token),
      role: input.role,
      teamId: input.teamId ?? null,
      websiteId: input.websiteId ?? null,
      invitedById: user.id,
      expiresAt: inviteExpiry(input.expiresInDays ?? 7),
    },
    include: inviteInclude,
  });
  const mail = await sendInviteMail(invite, token, input.origin);
  return { invite: inviteShape(invite), mailStatus: mail.status };
}

export async function sendInviteMail(
  invite: InviteRow, token: string, origin: string,
) {
  const base = (process.env.APP_URL || origin).replace(/\/+$/, "");
  const link = `${base}/invite/accept?token=${encodeURIComponent(token)}`;
  const locale = resolveMailLocale(invite.language);
  const invited = invite.role === "guest"
    ? mt(locale, "You have been invited to view the {0} dashboard in Pulse.",
        [invite.website?.name || "website"])
    : mt(locale, "You have been invited to join the {0} team in Pulse.",
        [invite.team?.name || "team"]);
  return sendLoggedEmail({
    to: invite.email,
    subject: mt(locale, "You have been invited to Pulse"),
    kind: "invite",
    text: [
      invited,
      "",
      mt(locale, "Open this link to accept: {0}", [link]),
      "",
      mt(locale, "The link works once and expires on {0}.",
        [locale === "en" ? invite.expiresAt.toUTCString() : mailDate(locale, invite.expiresAt)]),
      mt(locale, "If you were not expecting this, you can ignore this email."),
    ].join("\n"),
  });
}

export async function listInvites(
  user: { id: string; role: string },
  scope: { teamId?: string | null; websiteId?: string | null },
) {
  if (!scope.teamId && !scope.websiteId) {
    throw badRequest("Choose a team or a website");
  }
  await assertCanInvite(user, { ...scope, role: scope.teamId ? "team-member" : "guest" });
  const rows = await prisma.teamInvite.findMany({
    where: {
      ...(scope.teamId ? { teamId: scope.teamId } : {}),
      ...(scope.websiteId ? { websiteId: scope.websiteId } : {}),
    },
    include: inviteInclude,
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return rows.map(inviteShape);
}

export async function loadInviteForManager(
  user: { id: string; role: string }, inviteId: string,
) {
  const invite = await prisma.teamInvite.findUnique({
    where: { id: inviteId }, include: inviteInclude,
  });
  if (!invite) throw notFound("Invitation not found");
  await assertCanInvite(user, {
    teamId: invite.teamId, websiteId: invite.websiteId,
    role: invite.role as InviteRole,
  });
  return invite;
}

// Accept an invite. A signed-in user accepts onto their own account. With
// no session, a username and password create the account first (view-only
// for guests). The invite is consumed in the same transaction as the
// membership, so a failed accept leaves it usable.
export async function acceptInvite(input: {
  token: string;
  sessionUserId?: string | null;
  username?: string;
  password?: string;
}) {
  const invite = await prisma.teamInvite.findUnique({
    where: { tokenHash: hashInviteToken(input.token) },
    include: inviteInclude,
  });
  if (!invite || !inviteIsLive(invite)) {
    throw badRequest("This invitation link is not valid any more. Ask for a new one.");
  }

  let userId = input.sessionUserId || null;
  let createdAccount = false;
  if (!userId) {
    const username = (input.username || "").trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9._-]*$/.test(username) || username.length < 2 || username.length > 64) {
      throw badRequest("Choose a username with letters, numbers, dots or dashes");
    }
    if (!input.password || input.password.length < 8 || input.password.length > 200) {
      throw badRequest("Choose a password of at least 8 characters");
    }
    const existing = await prisma.user.findUnique({ where: { username } });
    if (existing) throw badRequest("That username is already taken");
    createdAccount = true;
    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          username,
          passwordHash: hashPassword(input.password as string),
          role: invite.role === "guest" ? "view-only" : "user",
        },
      });
      await grantInvite(tx, invite, created.id);
      return created;
    });
    userId = user.id;
  } else {
    await prisma.$transaction(async (tx) => {
      await grantInvite(tx, invite, userId as string);
    });
  }

  return {
    ok: true,
    createdAccount,
    role: invite.role,
    teamId: invite.teamId,
    websiteId: invite.websiteId,
    teamName: invite.team?.name ?? null,
    websiteName: invite.website?.name ?? null,
  };
}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

async function grantInvite(tx: Tx, invite: InviteRow & { id: string }, userId: string) {
  // Re-check inside the transaction and consume first, so two accepts of
  // the same link cannot both grant access.
  const consumed = await tx.teamInvite.updateMany({
    where: { id: invite.id, acceptedAt: null, revokedAt: null },
    data: { acceptedAt: new Date(), acceptedById: userId },
  });
  if (!consumed.count) throw badRequest("This invitation has already been used");
  if (invite.role === "guest") {
    if (!invite.websiteId) throw badRequest("This guest invitation has no website");
    await tx.websiteGuest.upsert({
      where: { websiteId_userId: { websiteId: invite.websiteId, userId } },
      create: { websiteId: invite.websiteId, userId },
      update: {},
    });
    return;
  }
  if (!invite.teamId) throw badRequest("This invitation has no team");
  await tx.teamUser.upsert({
    where: { teamId_userId: { teamId: invite.teamId, userId } },
    create: { teamId: invite.teamId, userId, role: invite.role },
    update: {},
  });
}
