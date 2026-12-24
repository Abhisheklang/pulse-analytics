import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { ApiError, badRequest, errorResponse, readJson } from "@/server/errors";
import { randomSlug } from "@/server/entities";
import { isStrongAccessCode } from "@/server/batch-b";
import { requireTeamMember, requireTeamRank, teamShape } from "@/server/teams";
type Ctx = { params: Promise<{ teamId: string }> };

export async function GET(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req);
    const { teamId } = await ctx.params;
    await requireTeamMember(user, teamId);
    return NextResponse.json(await teamShape(teamId, user.id, user.role));
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req);
    const { teamId } = await ctx.params;
    await requireTeamRank(user, teamId, 3, "Editing a team needs a team manager or owner");
    const body = z.object({
      name: z.string().min(1).max(100).optional(),
      logoUrl: z.string().max(500).nullable().optional(),
      accessCode: z.string().min(12).max(60).nullable().optional(),
      regenerateAccessCode: z.boolean().optional(),
      twoFactorRequired: z.boolean().optional(),
    }).parse(await readJson(req));
    if (body.accessCode && !isStrongAccessCode(body.accessCode)) {
      throw badRequest("Access codes need at least 12 characters with letters and numbers, or regenerate a random code");
    }
    let accessCode = body.accessCode;
    if (body.regenerateAccessCode) accessCode = randomSlug(16);
    if (accessCode) {
      const clash = await prisma.team.findUnique({ where: { accessCode } });
      if (clash && clash.id !== teamId) throw badRequest("That access code is already in use");
    }
    await prisma.team.update({
      where: { id: teamId },
      data: {
        ...(body.name !== undefined ? { name: body.name.trim() } : {}),
        ...(body.logoUrl !== undefined ? { logoUrl: body.logoUrl } : {}),
        ...(accessCode !== undefined ? { accessCode } : {}),
        ...(body.twoFactorRequired !== undefined ? { twoFactorRequired: body.twoFactorRequired } : {}),
      },
    });
    return NextResponse.json(await teamShape(teamId, user.id, user.role));
  } catch (error) {
    if (error instanceof z.ZodError) return errorResponse(new ApiError(400, "bad-request", "Invalid team details"));
    return errorResponse(error);
  }
}

export async function DELETE(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req);
    const { teamId } = await ctx.params;
    await requireTeamRank(user, teamId, 4, "Only a team owner can delete the team");
    await prisma.team.update({ where: { id: teamId }, data: { deletedAt: new Date() } });
    return NextResponse.json({ ok: true });
  } catch (error) { return errorResponse(error); }
}
