import { NextResponse } from "next/server";
import { z } from "zod";
import { createToken, publicUser, SESSION_COOKIE, verifyPartialToken } from "@/server/auth";
import { twoFactorRequirement, verifyTwoFactorCode } from "@/server/twofactor";
import { audit } from "@/server/wave5";
import { ApiError, badRequest, errorResponse, readJson } from "@/server/errors";

// Exchanges the short-lived partial token from password login, plus a code,
// for a full session.
export async function POST(req: Request) {
  try {
    const body = z.object({
      partialToken: z.string().min(10).optional(),
      code: z.string().min(6).max(20),
    }).safeParse(await readJson(req));
    if (!body.success) throw badRequest("Enter the code from your authenticator app, or a backup code");
    const auth = req.headers.get("authorization") || "";
    const token = body.data.partialToken
      || (auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "");
    const user = token ? await verifyPartialToken(token) : null;
    if (!user) {
      throw new ApiError(401, "unauthorized", "This sign-in step has expired. Sign in again.");
    }
    const result = await verifyTwoFactorCode(user.id, body.data.code);
    await audit(user, "two-factor.verify", null, { method: result.method });
    const requirement = await twoFactorRequirement(user);
    const session = await createToken(user);
    const res = NextResponse.json({
      token: session,
      user: { ...publicUser(user), twoFactorSetupRequired: false },
      twoFactorRequired: requirement.required,
    });
    res.cookies.set(SESSION_COOKIE, session, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 30 * 86400 });
    return res;
  } catch (error) { return errorResponse(error); }
}
