import { z } from "zod";
import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { ApiError, badRequest } from "@/server/errors";

export const GET = websiteRoute(async ({ websiteId }) => {
  return prisma.sessionReplaySaved.findMany({
      take: 500,
    where: { websiteId }, orderBy: { createdAt: "desc" },
  });
}, { share: false });

export const POST = websiteRoute(async ({ websiteId, body }) => {
  const parsed = z.object({
    visitId: z.string().uuid(), name: z.string().trim().min(1).max(120),
  }).safeParse(await body());
  if (!parsed.success) throw badRequest("A name and a replay are required");
  const exists = await prisma.sessionReplay.findFirst({
    where: { websiteId, visitId: parsed.data.visitId }, select: { id: true },
  });
  if (!exists) throw new ApiError(404, "not-found", "Replay not found");
  return prisma.sessionReplaySaved.upsert({
    where: { websiteId_visitId: { websiteId, visitId: parsed.data.visitId } },
    create: { websiteId, visitId: parsed.data.visitId, name: parsed.data.name },
    update: { name: parsed.data.name },
  });
}, { update: true });
