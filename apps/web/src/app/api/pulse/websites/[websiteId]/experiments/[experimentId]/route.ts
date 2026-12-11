import { z } from "zod";
import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { badRequest, notFound } from "@/server/errors";
import { audit, experimentResults, parseVariants } from "@/server/pulse";

async function find(websiteId: string, experimentId: string) {
  const row = await prisma.pulseExperiment.findFirst({
    where: { id: experimentId, websiteId },
  });
  if (!row) throw notFound("Experiment not found");
  return row;
}

export const GET = websiteRoute(async ({ websiteId, params }) =>
  experimentResults(await find(websiteId, params.experimentId)));

export const PUT = websiteRoute(async ({ websiteId, params, body, user }) => {
  const row = await find(websiteId, params.experimentId);
  const parsed = z.object({
    name: z.string().trim().min(1).max(100).optional(),
    conversionEvent: z.string().trim().min(1).max(100).optional(),
    status: z.enum(["draft", "running", "paused"]).optional(),
    variants: z.unknown().optional(),
  }).safeParse(await body());
  if (!parsed.success) throw badRequest("Check the experiment fields");
  const updated = await prisma.pulseExperiment.update({
    where: { id: row.id },
    data: {
      ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
      ...(parsed.data.conversionEvent !== undefined
        ? { conversionEvent: parsed.data.conversionEvent } : {}),
      ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
      ...(parsed.data.variants !== undefined
        ? { variants: parseVariants(parsed.data.variants) as object } : {}),
    },
  });
  await audit(user, "experiment.update", websiteId, {
    experimentId: row.id, status: updated.status,
  });
  return experimentResults(updated);
}, { update: true });

export const DELETE = websiteRoute(async ({ websiteId, params, user }) => {
  const row = await find(websiteId, params.experimentId);
  await prisma.pulseExperiment.delete({ where: { id: row.id } });
  await audit(user, "experiment.delete", websiteId, { experimentId: row.id });
  return { ok: true };
}, { update: true });
