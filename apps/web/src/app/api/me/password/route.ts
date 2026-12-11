
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { createToken, hashPassword, publicUser, requireUser, SESSION_COOKIE, verifyPassword } from "@/server/auth";
import { ApiError, errorResponse, readJson } from "@/server/errors";
export async function POST(req: Request) {
  try {
    const user = await requireUser(req, { allowPasswordChange: true, sessionOnly: true, allowSetup: true });
    const body = z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(8) }).parse(await readJson(req));
    if (!verifyPassword(body.currentPassword, user.passwordHash)) {
      throw new ApiError(400, "bad-request", "Current password is incorrect");
    }
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: hashPassword(body.newPassword), passwordChangeRequired: false },
    });
    await prisma.pulseOnboarding.upsert({
      where: { userId: user.id },
      create: { userId: user.id, passwordChanged: true },
      update: { passwordChanged: true },
    });
    const token = await createToken(updated);
    const res = NextResponse.json({ token, user: publicUser(updated) });
    res.cookies.set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 30 * 86400 });
    return res;
  } catch (error) {
    if (error instanceof z.ZodError) return errorResponse(new ApiError(400, "bad-request", "New password must be at least 8 characters"));
    return errorResponse(error);
  }
}
