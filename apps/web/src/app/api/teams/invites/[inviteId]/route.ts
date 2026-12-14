import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { badRequest, errorResponse } from "@/server/errors";
import { inviteShape, loadInviteForManager } from "@/server/invites";
import { inviteStatus } from "@/server/batch-b";

type Ctx = { params: Promise<{ inviteId: string }> };

// Revoke a pending invitation. The link stops working straight away.
export async function DELETE(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req, { sessionOnly: true });
    const { inviteId } = await ctx.params;
    const invite = await loadInviteForManager(user, inviteId);
    if (inviteStatus(invite) !== "pending") {
      throw badRequest("Only a pending invitation can be revoked");
    }
    const updated = await prisma.teamInvite.update({
      where: { id: invite.id },
      data: { revokedAt: new Date() },
      include: { team: { select: { name: true } }, website: { select: { name: true } } },
    });
    return NextResponse.json(inviteShape(updated));
  } catch (error) { return errorResponse(error); }
}
