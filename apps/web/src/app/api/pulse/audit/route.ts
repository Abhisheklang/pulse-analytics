import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { errorResponse } from "@/server/errors";
import { requireAdmin } from "@/server/pulse";

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    const query = new URL(req.url).searchParams;
    const action = query.get("action") || "";
    const limit = Math.min(200, Math.max(1, Number(query.get("limit") || 80) || 80));
    const rows = await prisma.pulseAuditLog.findMany({
      where: action ? { action: { contains: action } } : {},
      orderBy: { createdAt: "desc" }, take: limit,
    });
    const websites = await prisma.website.findMany({
      where: { id: { in: rows.map((row) => row.websiteId).filter(Boolean) as string[] } },
      select: { id: true, name: true },
    });
    const names = new Map(websites.map((site) => [site.id, site.name]));
    return NextResponse.json(rows.map((row) => ({
      id: row.id, username: row.username, action: row.action,
      websiteId: row.websiteId,
      websiteName: row.websiteId ? names.get(row.websiteId) || null : null,
      details: row.details, createdAt: row.createdAt.toISOString(),
    })));
  } catch (error) { return errorResponse(error); }
}
