import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { requireAdminUser } from "@/server/auth";
import { GLOBAL_TWO_FACTOR_KEY, twoFactorStatus } from "@/server/twofactor";
import { audit } from "@/server/wave5";
import { badRequest, errorResponse, readJson } from "@/server/errors";

export async function POST(req: Request) {
  try {
    const admin = await requireAdminUser(req);
    const body = z.object({ required: z.boolean() }).safeParse(await readJson(req));
    if (!body.success) throw badRequest("Say whether two-factor sign-in is required for everyone");
    if (body.data.required && !(await twoFactorStatus(admin)).enabled) {
      throw badRequest("Set up two-factor sign-in on your own account first, so you are not locked out of admin");
    }
    await prisma.appSetting.upsert({
      where: { key: GLOBAL_TWO_FACTOR_KEY },
      create: { key: GLOBAL_TWO_FACTOR_KEY, value: String(body.data.required) },
      update: { value: String(body.data.required) },
    });
    await audit(admin, "two-factor.policy.global", null, { required: body.data.required });
    return NextResponse.json({ required: body.data.required });
  } catch (error) { return errorResponse(error); }
}
