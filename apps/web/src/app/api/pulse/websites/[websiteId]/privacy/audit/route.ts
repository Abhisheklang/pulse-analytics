import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId }) => {
  const rows = await prisma.pulseAuditLog.findMany({
    where: { websiteId }, orderBy: { createdAt: "desc" }, take: 50,
  });
  return rows.map((row) => ({
    id: row.id, username: row.username, action: row.action,
    details: row.details, createdAt: row.createdAt.toISOString(),
  }));
}, { update: true });
