import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { requireAdminUser } from "@/server/auth";
import { errorResponse } from "@/server/errors";
import { emailLogShape } from "@/server/email-log";

// Admin: recent sent-email log plus the suppression list.
export async function GET(req: Request) {
  try {
    await requireAdminUser(req);
    const url = new URL(req.url);
    const status = url.searchParams.get("status");
    const [logs, suppressions] = await Promise.all([
      prisma.emailLog.findMany({
        where: status ? { status } : {},
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.emailSuppression.findMany({ orderBy: { createdAt: "desc" }, take: 200 }),
    ]);
    return NextResponse.json({
      logs: logs.map(emailLogShape),
      suppressions: suppressions.map((row) => ({
        id: row.id, email: row.email, reason: row.reason,
        createdAt: row.createdAt.toISOString(),
      })),
    });
  } catch (error) { return errorResponse(error); }
}
