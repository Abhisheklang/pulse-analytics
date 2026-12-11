import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { createToken, publicUser, requireUser, SESSION_COOKIE } from "@/server/auth";
import {
  decryptSecret, hashBackupCode, makeBackupCodes, matchTotp,
} from "@/server/twofactor";
import { audit } from "@/server/wave5";
import { ApiError, badRequest, errorResponse, readJson } from "@/server/errors";

export async function POST(req: Request) {
  try {
    const user = await requireUser(req, { sessionOnly: true, allowSetup: true, allowPasswordChange: true });
    const body = z.object({ code: z.string().min(6).max(12) }).safeParse(await readJson(req));
    if (!body.success) throw badRequest("Enter the 6 digit code from your authenticator app");
    const record = await prisma.twoFactorAuth.findUnique({ where: { userId: user.id } });
    if (!record?.pendingSecretEncrypted) {
      throw badRequest("Start the setup again so a fresh secret is issued");
    }
    const secret = decryptSecret(record.pendingSecretEncrypted);
    const counter = matchTotp(secret, body.data.code);
    if (counter === null) {
      throw new ApiError(401, "unauthorized", "That code is not correct. Check the time on your device and try the next code.");
    }
    const backupCodes = makeBackupCodes();
    await prisma.$transaction([
      prisma.twoFactorAuth.update({
        where: { userId: user.id },
        data: {
          secretEncrypted: record.pendingSecretEncrypted,
          pendingSecretEncrypted: null, enabled: true, confirmedAt: new Date(),
        },
      }),
      prisma.twoFactorBackupCode.deleteMany({ where: { userId: user.id } }),
      prisma.twoFactorBackupCode.createMany({
        data: backupCodes.map((code) => ({ userId: user.id, codeHash: hashBackupCode(code) })),
      }),
      prisma.twoFactorOtpUsed.create({ data: { userId: user.id, counter: BigInt(counter) } }),
    ]);
    await audit(user, "two-factor.enable", null, {});
    // A setup-restricted session becomes a full session once enrolment is done.
    const token = await createToken(user);
    const res = NextResponse.json({ ok: true, backupCodes, token, user: publicUser(user) });
    res.cookies.set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 30 * 86400 });
    return res;
  } catch (error) { return errorResponse(error); }
}
