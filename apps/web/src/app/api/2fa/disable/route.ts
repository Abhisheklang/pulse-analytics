import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, verifyPassword } from "@/server/auth";
import { clearTwoFactor, twoFactorRequirement, verifyTwoFactorCode } from "@/server/twofactor";
import { audit } from "@/server/wave5";
import { ApiError, badRequest, errorResponse, forbidden, readJson } from "@/server/errors";

export async function POST(req: Request) {
  try {
    const user = await requireUser(req, { sessionOnly: true });
    const body = z.object({
      password: z.string().min(1), code: z.string().min(6).max(20),
    }).safeParse(await readJson(req));
    if (!body.success) throw badRequest("Enter your password and a current code");
    const requirement = await twoFactorRequirement(user);
    if (requirement.required) {
      throw forbidden(`Two-factor sign-in is required by ${requirement.sources.join(", ")}, so it cannot be turned off here`);
    }
    if (!verifyPassword(body.data.password, user.passwordHash)) {
      throw new ApiError(401, "unauthorized", "That password is not correct");
    }
    await verifyTwoFactorCode(user.id, body.data.code);
    await clearTwoFactor(user.id);
    await audit(user, "two-factor.disable", null, {});
    return NextResponse.json({ ok: true });
  } catch (error) { return errorResponse(error); }
}
