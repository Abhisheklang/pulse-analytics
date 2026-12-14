import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { badRequest, errorResponse } from "@/server/errors";
import { inviteShape, loadInviteForManager, sendInviteMail } from "@/server/invites";
import {
  hashInviteToken, inviteExpiry, inviteStatus, newInviteToken,
} from "@/server/batch-b";

type Ctx = { params: Promise<{ inviteId: string }> };

// Resend a pending invitation with a fresh token and a fresh expiry.
// The old link stops working as soon as the token rotates.
export async function POST(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req, { sessionOnly: true });
    const { inviteId } = await ctx.params;
    const invite = await loadInviteForManager(user, inviteId);
    if (inviteStatus(invite) === "accepted" || inviteStatus(invite) === "revoked") {
      throw badRequest("Only a pending or expired invitation can be resent");
    }
    const token = newInviteToken();
    const updated = await prisma.teamInvite.update({
      where: { id: invite.id },
      data: { tokenHash: hashInviteToken(token), expiresAt: inviteExpiry(7) },
      include: { team: { select: { name: true } }, website: { select: { name: true } } },
    });
    const mail = await sendInviteMail(updated, token, new URL(req.url).origin);
    return NextResponse.json({ invite: inviteShape(updated), mailStatus: mail.status });
  } catch (error) { return errorResponse(error); }
}
