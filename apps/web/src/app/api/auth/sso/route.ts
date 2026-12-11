import { NextResponse } from "next/server";
import { z } from "zod";
import { jwtVerify } from "jose";
import { prisma } from "@/server/db";
import { createToken, publicUser, SESSION_COOKIE } from "@/server/auth";
import { twoFactorStatus } from "@/server/twofactor";
import { ApiError, badRequest, errorResponse, readJson } from "@/server/errors";

// Single sign-on token exchange. It only works when the operator sets
// SSO_SECRET and their identity provider signs a short-lived HS256 token
// with that secret naming the Pulse username in the `username` claim (or
// the subject). Without the secret this install honestly says so. Accounts
// with two-factor sign-in still need their code after SSO.
export async function POST(req: Request) {
  try {
    const secret = process.env.SSO_SECRET;
    if (!secret) {
      throw new ApiError(400, "bad-request", "Single sign-on is not configured on this install");
    }
    const body = z.object({ token: z.string().min(10) }).safeParse(await readJson(req));
    if (!body.success) throw badRequest("A sign-on token is required");
    let username = "";
    try {
      const { payload } = await jwtVerify(
        body.data.token, new TextEncoder().encode(secret),
        { algorithms: ["HS256"] },
      );
      username = String(payload.username || payload.sub || "").toLowerCase();
    } catch {
      throw new ApiError(401, "unauthorized", "That sign-on token is not valid or has expired");
    }
    if (!username) throw new ApiError(401, "unauthorized", "That sign-on token does not name a user");
    const user = await prisma.user.findUnique({ where: { username } });
    if (!user || user.deletedAt) {
      throw new ApiError(401, "unauthorized", "No Pulse account matches that sign-on token");
    }
    const status = await twoFactorStatus(user);
    if (status.enabled) {
      const { createPartialToken } = await import("@/server/auth");
      return NextResponse.json({
        requiresTwoFactor: true, partialToken: await createPartialToken(user),
      });
    }
    const token = await createToken(user, {
      scope: status.required ? "setup" : "full", expiresIn: "1d",
    });
    const res = NextResponse.json({
      token,
      user: { ...publicUser(user), twoFactorSetupRequired: status.required },
    });
    res.cookies.set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 86400 });
    return res;
  } catch (error) { return errorResponse(error); }
}
