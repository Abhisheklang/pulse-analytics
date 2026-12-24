import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { badRequest, errorResponse, readJson } from "@/server/errors";
import { audit, encryptSmtpPassword, mailSettings, requireAdmin } from "@/server/pulse";

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    return NextResponse.json(await mailSettings());
  } catch (error) { return errorResponse(error); }
}

export async function PUT(req: Request) {
  try {
    const user = await requireAdmin(req);
    const body = z.object({
      smtpHost: z.string().trim().max(255).nullable().optional(),
      smtpPort: z.number().int().min(1).max(65535).optional(),
      smtpSecure: z.boolean().optional(),
      smtpUser: z.string().trim().max(255).nullable().optional(),
      smtpPassword: z.string().max(500).nullable().optional(),
      fromName: z.string().trim().max(100).nullable().optional(),
      fromEmail: z.string().trim().max(255).nullable().optional(),
    }).safeParse(await readJson(req));
    if (!body.success) throw badRequest("Check the mail settings");
    if (body.data.fromEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(body.data.fromEmail)) {
      throw badRequest("The from address does not look like an email address");
    }
    const data = { ...body.data };
    // A masked password sent back unchanged keeps the stored one.
    if (data.smtpPassword === "••••••••") delete data.smtpPassword;
    else if (data.smtpPassword) data.smtpPassword = encryptSmtpPassword(data.smtpPassword);
    await prisma.pulseSettings.upsert({
      where: { id: 1 }, create: { id: 1, ...data }, update: data,
    });
    await audit(user, "settings.smtp", null, { host: data.smtpHost ?? null });
    return NextResponse.json(await mailSettings());
  } catch (error) { return errorResponse(error); }
}
