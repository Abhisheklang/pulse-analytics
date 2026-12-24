import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { ApiError, errorResponse, notFound, readJson } from "@/server/errors";
import { teamShape } from "@/server/teams";
import { clientIpFromHeaders, makeRateLimiter } from "@/server/batch-b";
import { audit } from "@/server/wave5";

// Joining grants update rights, so guessing is throttled per account and
// per address: 10 attempts in 15 minutes each.
const userLimiter = makeRateLimiter(10, 15 * 60 * 1000);
const ipLimiter = makeRateLimiter(30, 15 * 60 * 1000);

export async function POST(req: Request) {
  try {
    const user = await requireUser(req, { sessionOnly: true });
    const ip = clientIpFromHeaders(req.headers);
    if (!userLimiter.check(user.id) || (ip !== "unknown" && !ipLimiter.check(ip))) {
      throw new ApiError(429, "rate-limited", "Too many join attempts. Wait a few minutes and try again.");
    }
    const body = z.object({ accessCode: z.string().min(1).max(60) }).parse(await readJson(req));
    const team = await prisma.team.findFirst({
      where: { accessCode: body.accessCode.trim(), deletedAt: null },
    });
    if (!team) {
      await audit(user, "team.join.failed", null, {});
      throw notFound("No team matches that access code");
    }
    await prisma.teamUser.upsert({
      where: { teamId_userId: { teamId: team.id, userId: user.id } },
      create: { teamId: team.id, userId: user.id, role: "team-member" },
      update: {},
    });
    userLimiter.clear(user.id);
    await audit(user, "team.join", null, { teamId: team.id });
    return NextResponse.json(await teamShape(team.id, user.id, user.role));
  } catch (error) {
    if (error instanceof z.ZodError) return errorResponse(new ApiError(400, "bad-request", "An access code is required"));
    return errorResponse(error);
  }
}
