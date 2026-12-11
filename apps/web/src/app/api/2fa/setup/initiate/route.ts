import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { base32Encode, encryptSecret } from "@/server/twofactor";
import { ApiError, errorResponse } from "@/server/errors";

export async function POST(req: Request) {
  try {
    const user = await requireUser(req, { sessionOnly: true, allowSetup: true, allowPasswordChange: true });
    const existing = await prisma.twoFactorAuth.findUnique({ where: { userId: user.id } });
    if (existing?.enabled) {
      throw new ApiError(409, "conflict", "Two-factor sign-in is already on for this account. Turn it off first to set it up again.");
    }
    const secret = base32Encode(randomBytes(20));
    await prisma.twoFactorAuth.upsert({
      where: { userId: user.id },
      create: { userId: user.id, pendingSecretEncrypted: encryptSecret(secret) },
      update: { pendingSecretEncrypted: encryptSecret(secret) },
    });
    const label = encodeURIComponent(`Pulse:${user.username}`);
    return NextResponse.json({
      secret,
      otpauthUrl: `otpauth://totp/${label}?secret=${secret}&issuer=Pulse&digits=6&period=30`,
    });
  } catch (error) { return errorResponse(error); }
}
