import { z } from "zod";
import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { badRequest, notFound } from "@/server/errors";
import { audit, maskConfig, mergeConfig } from "@/server/wave5";
import { assertExportConfig } from "@/server/warehouse";

export const PUT = websiteRoute(async ({ websiteId, params, body, user }) => {
  const parsed = z.object({
    name: z.string().trim().min(1).max(100).optional(),
    destination: z.enum(["local", "s3", "bigquery"]).optional(),
    format: z.enum(["ndjson", "csv"]).optional(),
    enabled: z.boolean().optional(),
    config: z.record(z.string(), z.unknown()).optional(),
  }).safeParse(await body());
  if (!parsed.success) throw badRequest("Check the export settings");
  const job = await prisma.pulseExportJob.findFirst({
    where: { id: params.jobId, websiteId },
  });
  if (!job) throw notFound("Export job not found");
  const nextConfig = parsed.data.config
    ? mergeConfig(job.config, parsed.data.config) as Record<string, unknown>
    : (job.config || {}) as Record<string, unknown>;
  assertExportConfig(parsed.data.destination || job.destination, nextConfig);
  const updated = await prisma.pulseExportJob.update({
    where: { id: job.id },
    data: {
      ...(parsed.data.name ? { name: parsed.data.name } : {}),
      ...(parsed.data.destination ? { destination: parsed.data.destination } : {}),
      ...(parsed.data.format ? { format: parsed.data.format } : {}),
      ...(parsed.data.enabled !== undefined ? { enabled: parsed.data.enabled } : {}),
      ...(parsed.data.config ? { config: nextConfig as object } : {}),
    },
  });
  await audit(user, "export.job-update", websiteId, { jobId: job.id });
  return {
    id: updated.id, name: updated.name, destination: updated.destination,
    format: updated.format, config: maskConfig(updated.config),
    enabled: updated.enabled, lastRunAt: updated.lastRunAt?.toISOString() ?? null,
  };
}, { update: true });

export const DELETE = websiteRoute(async ({ websiteId, params, user }) => {
  const job = await prisma.pulseExportJob.findFirst({
    where: { id: params.jobId, websiteId },
  });
  if (!job) throw notFound("Export job not found");
  await prisma.pulseExportJob.delete({ where: { id: job.id } });
  await audit(user, "export.job-delete", websiteId, { jobId: job.id });
  return { ok: true };
}, { update: true });
