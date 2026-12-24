import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import {
  checkLoginRate, clearLoginRate, createPartialToken, createToken,
  loginPairLimit, publicUser, SESSION_COOKIE, verifyPassword,
  verifyPasswordTiming,
} from "@/server/auth";
import { twoFactorRequirement, twoFactorStatus } from "@/server/twofactor";
import { ApiError, errorResponse, readJson } from "@/server/errors";
import { clientIp } from "@/server/ingestion";

export async function POST(req: Request) {
  try {
    if (process.env.DISABLE_LOGIN) throw new ApiError(403, "forbidden", "Login is disabled");
    const body = z.object({ username: z.string().min(1), password: z.string().min(1) }).parse(await readJson(req));
    const ip = clientIp(req);
    const key = `${body.username.toLowerCase()}|${ip}`;
    const usernameKey = `user:${body.username.toLowerCase()}`;
    if (!checkLoginRate(key, loginPairLimit(ip))
      || !checkLoginRate(usernameKey, 100)) {
      throw new ApiError(429, "rate-limited", "Too many login attempts. Try again later.");
    }
    const user = await prisma.user.findUnique({ where: { username: body.username.toLowerCase() } });
    if (!user || user.deletedAt) {
      // Same scrypt work as a real account, so timing does not reveal
      // whether the username exists.
      verifyPasswordTiming(body.password);
      throw new ApiError(401, "unauthorized", "Incorrect username or password");
    }
    if (!verifyPassword(body.password, user.passwordHash)) {
      throw new ApiError(401, "unauthorized", "Incorrect username or password");
    }
    clearLoginRate(key);
    clearLoginRate(usernameKey);
    const status = await twoFactorStatus(user);
    if (status.enabled) {
      // No session yet. The partial token only works for the verify step.
      return NextResponse.json({
        requiresTwoFactor: true,
        partialToken: await createPartialToken(user),
      });
    }
    const requirement = await twoFactorRequirement(user);
    if (requirement.required) {
      // Restricted session: it can only complete two-factor setup.
      const token = await createToken(user, { scope: "setup", expiresIn: "1d" });
      const res = NextResponse.json({
        token,
        user: { ...publicUser(user), twoFactorSetupRequired: true },
        twoFactorSetupRequired: true,
        requiredBy: requirement.sources,
      });
      res.cookies.set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 86400 });
      return res;
    }
    const token = await createToken(user);
    const res = NextResponse.json({
      token, user: { ...publicUser(user), twoFactorSetupRequired: false },
    });
    res.cookies.set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 30 * 86400 });
    return res;
  } catch (error) {
    if (error instanceof z.ZodError) return errorResponse(new ApiError(400, "bad-request", "Username and password are required"));
    return errorResponse(error);
  }
}
