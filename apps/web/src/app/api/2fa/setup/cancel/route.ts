import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { errorResponse } from "@/server/errors";
export async function POST(req: Request) {
  try {
    const user = await requireUser(req, { sessionOnly: true, allowSetup: true, allowPasswordChange: true });
    await prisma.twoFactorAuth.updateMany({
      where: { userId: user.id, enabled: false },
      data: { pendingSecretEncrypted: null },
    });
    return NextResponse.json({ ok: true });
  } catch (error) { return errorResponse(error); }
}
