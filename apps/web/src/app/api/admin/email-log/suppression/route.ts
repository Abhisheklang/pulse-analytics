import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { requireAdminUser } from "@/server/auth";
import { ApiError, badRequest, errorResponse, readJson } from "@/server/errors";
import { isEmailShape, normalizeEmail } from "@/server/batch-b";

// Admin: add an address to the suppression list, or remove one with DELETE
// and ?email=. Suppressed addresses are skipped before any logged send.
export async function POST(req: Request) {
  try {
    const user = await requireAdminUser(req);
    const body = z.object({
      email: z.string().trim().min(3).max(255),
      reason: z.string().trim().max(200).optional(),
    }).parse(await readJson(req));
    const email = normalizeEmail(body.email);
    if (!isEmailShape(email)) throw badRequest("That email address does not look right");
    const row = await prisma.emailSuppression.upsert({
      where: { email },
      create: { email, reason: body.reason || null, createdById: user.id },
      update: { reason: body.reason || null },
    });
    return NextResponse.json({
      id: row.id, email: row.email, reason: row.reason,
      createdAt: row.createdAt.toISOString(),
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return errorResponse(new ApiError(400, "bad-request", "Add an email address"));
    }
    return errorResponse(error);
  }
}

export async function DELETE(req: Request) {
  try {
    await requireAdminUser(req);
    const email = normalizeEmail(new URL(req.url).searchParams.get("email") || "");
    if (!email) throw badRequest("Add an email address");
    await prisma.emailSuppression.deleteMany({ where: { email } });
    return NextResponse.json({ ok: true, email });
  } catch (error) { return errorResponse(error); }
}
