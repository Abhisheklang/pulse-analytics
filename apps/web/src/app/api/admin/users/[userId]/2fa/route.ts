import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { requireAdminUser } from "@/server/auth";
import { clearTwoFactor, twoFactorStatus } from "@/server/twofactor";
import { audit } from "@/server/wave5";
import { badRequest, errorResponse, notFound, readJson } from "@/server/errors";
type Ctx = { params: Promise<{ userId: string }> };

async function target(userId: string) {
  const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null } });
  if (!user) throw notFound("User not found");
  return user;
}

export async function GET(req: Request, ctx: Ctx) {
  try {
    await requireAdminUser(req);
    const user = await target((await ctx.params).userId);
    return NextResponse.json({
      userId: user.id, username: user.username,
      accountRequired: user.twoFactorRequired,
      ...(await twoFactorStatus(user)),
    });
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request, ctx: Ctx) {
  try {
    const admin = await requireAdminUser(req);
    const user = await target((await ctx.params).userId);
    const body = z.object({ required: z.boolean() }).safeParse(await readJson(req));
    if (!body.success) throw badRequest("Say whether two-factor sign-in is required for this user");
    await prisma.user.update({
      where: { id: user.id }, data: { twoFactorRequired: body.data.required },
    });
    await audit(admin, "two-factor.policy.user", null,
      { username: user.username, required: body.data.required });
    return NextResponse.json({ userId: user.id, accountRequired: body.data.required });
  } catch (error) { return errorResponse(error); }
}

// Reset removes the enrolment and backup codes. The user signs in with
// their password and sets two-factor up again if policy still requires it.
export async function DELETE(req: Request, ctx: Ctx) {
  try {
    const admin = await requireAdminUser(req);
    const user = await target((await ctx.params).userId);
    await clearTwoFactor(user.id);
    await audit(admin, "two-factor.reset", null, { username: user.username });
    return NextResponse.json({ ok: true });
  } catch (error) { return errorResponse(error); }
}
