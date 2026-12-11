import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { badRequest, errorResponse, readJson } from "@/server/errors";
import { onboardingState } from "@/server/pulse";

export async function GET(req: Request) {
  try {
    const user = await requireUser(req, { allowPasswordChange: true });
    return NextResponse.json(await onboardingState(user));
  } catch (error) { return errorResponse(error); }
}

export async function PUT(req: Request) {
  try {
    const user = await requireUser(req, { allowPasswordChange: true });
    const body = z.object({
      dismissed: z.boolean().optional(),
      passwordChanged: z.boolean().optional(),
      snippetConfirmed: z.boolean().optional(),
    }).safeParse(await readJson(req));
    if (!body.success) throw badRequest("Check the checklist update");
    await prisma.pulseOnboarding.upsert({
      where: { userId: user.id },
      create: { userId: user.id, ...body.data },
      update: body.data,
    });
    return NextResponse.json(await onboardingState(user));
  } catch (error) { return errorResponse(error); }
}
