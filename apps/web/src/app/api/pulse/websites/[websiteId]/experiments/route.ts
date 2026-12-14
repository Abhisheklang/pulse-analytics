import { z } from "zod";
import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { badRequest } from "@/server/errors";
import { audit, experimentResults, parseVariants } from "@/server/pulse";

export const GET = websiteRoute(async ({ websiteId }) => {
  const rows = await prisma.pulseExperiment.findMany({
      take: 1000,
    where: { websiteId }, orderBy: { createdAt: "desc" },
  });
  const results = [];
  for (const row of rows) results.push(await experimentResults(row));
  return results;
});

const experimentShape = z.object({
  name: z.string().trim().min(1).max(100),
  key: z.string().trim().regex(/^[a-z0-9][a-z0-9-_]{1,60}$/),
  conversionEvent: z.string().trim().min(1).max(100),
  status: z.enum(["draft", "running", "paused"]).optional(),
  variants: z.unknown(),
});

export const POST = websiteRoute(async ({ websiteId, body, user }) => {
  const parsed = experimentShape.safeParse(await body());
  if (!parsed.success) {
    throw badRequest("Check the experiment name, key and conversion event. Keys use lower case letters, numbers and dashes.");
  }
  const variants = parseVariants(parsed.data.variants);
  const existing = await prisma.pulseExperiment.findFirst({
    where: { websiteId, key: parsed.data.key },
  });
  if (existing) throw badRequest("An experiment with that key already exists on this website");
  const row = await prisma.pulseExperiment.create({
    data: {
      websiteId, name: parsed.data.name, key: parsed.data.key,
      conversionEvent: parsed.data.conversionEvent,
      status: parsed.data.status || "draft",
      variants: variants as object,
    },
  });
  await audit(user, "experiment.create", websiteId, { experimentId: row.id, key: row.key });
  return experimentResults(row);
}, { update: true });
