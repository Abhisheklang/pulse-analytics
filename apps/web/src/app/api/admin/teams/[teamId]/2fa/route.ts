import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { requireAdminUser } from "@/server/auth";
import { audit } from "@/server/wave5";
import { badRequest, errorResponse, notFound, readJson } from "@/server/errors";
type Ctx = { params: Promise<{ teamId: string }> };
export async function POST(req: Request, ctx: Ctx) {
  try {
    const admin = await requireAdminUser(req);
    const { teamId } = await ctx.params;
    const body = z.object({ required: z.boolean() }).safeParse(await readJson(req));
    if (!body.success) throw badRequest("Say whether two-factor sign-in is required for this team");
    const team = await prisma.team.findFirst({ where: { id: teamId, deletedAt: null } });
    if (!team) throw notFound("Team not found");
    const updated = await prisma.team.update({
      where: { id: team.id }, data: { twoFactorRequired: body.data.required },
    });
    await audit(admin, "two-factor.policy.team", null,
      { team: team.name, required: body.data.required });
    return NextResponse.json({ id: updated.id, twoFactorRequired: updated.twoFactorRequired });
  } catch (error) { return errorResponse(error); }
}
