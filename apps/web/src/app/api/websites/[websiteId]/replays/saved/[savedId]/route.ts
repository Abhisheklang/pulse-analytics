import { z } from "zod";
import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { badRequest, notFound } from "@/server/errors";

// The path value may be the saved row id or the replay visit id.
async function findSaved(websiteId: string, value: string) {
  return prisma.sessionReplaySaved.findFirst({
    where: { websiteId, OR: [{ id: value }, { visitId: value }] },
  });
}

export const GET = websiteRoute(async ({ websiteId, params }) => {
  const saved = await findSaved(websiteId, params.savedId);
  if (!saved) throw notFound("Saved replay not found");
  return saved;
}, { share: false });

// Save (or rename) the replay named in the path.
export const POST = websiteRoute(async ({ websiteId, params, body }) => {
  const parsed = z.object({
    name: z.string().trim().min(1).max(120),
  }).safeParse(await body());
  if (!parsed.success) throw badRequest("A name is required to save a replay");
  const existing = await findSaved(websiteId, params.savedId);
  const visitId = existing ? existing.visitId : params.savedId;
  const replay = await prisma.sessionReplay.findFirst({
    where: { websiteId, visitId }, select: { id: true },
  });
  if (!replay) throw notFound("Replay not found");
  return prisma.sessionReplaySaved.upsert({
    where: { websiteId_visitId: { websiteId, visitId } },
    create: { websiteId, visitId, name: parsed.data.name },
    update: { name: parsed.data.name },
  });
}, { update: true });

export const DELETE = websiteRoute(async ({ websiteId, params }) => {
  const saved = await findSaved(websiteId, params.savedId);
  if (!saved) throw notFound("Saved replay not found");
  await prisma.sessionReplaySaved.delete({ where: { id: saved.id } });
  return { ok: true };
}, { update: true });
