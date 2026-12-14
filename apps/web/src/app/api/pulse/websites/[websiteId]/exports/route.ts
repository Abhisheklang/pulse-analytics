import { z } from "zod";
import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { badRequest } from "@/server/errors";
import { audit, maskConfig, mergeConfig } from "@/server/wave5";
import { assertExportConfig } from "@/server/warehouse";

const jobShape = z.object({
  name: z.string().trim().min(1).max(100),
  destination: z.enum(["local", "s3", "bigquery"]),
  format: z.enum(["ndjson", "csv"]),
  enabled: z.boolean().optional(),
  config: z.record(z.string(), z.unknown()).optional(),
});

function present(job: {
  id: string; name: string; destination: string; format: string;
  config: unknown; enabled: boolean; lastRunAt: Date | null; createdAt: Date;
}) {
  return {
    id: job.id, name: job.name, destination: job.destination, format: job.format,
    config: maskConfig(job.config), enabled: job.enabled,
    lastRunAt: job.lastRunAt?.toISOString() ?? null,
    createdAt: job.createdAt.toISOString(),
  };
}

export const GET = websiteRoute(async ({ websiteId }) => {
  const [jobs, logs] = await Promise.all([
    prisma.pulseExportJob.findMany({
      take: 1000, where: { websiteId }, orderBy: { createdAt: "asc" } }),
    prisma.pulseExportLog.findMany({
      where: { websiteId }, orderBy: { createdAt: "desc" }, take: 30,
    }),
  ]);
  return {
    jobs: jobs.map(present),
    logs: logs.map((log) => ({
      id: log.id, jobId: log.jobId, destination: log.destination, format: log.format,
      rowsExported: log.rowsExported, bytes: log.bytes, status: log.status,
      error: log.error, fileName: log.fileName,
      createdAt: log.createdAt.toISOString(),
    })),
  };
}, { update: true });

export const POST = websiteRoute(async ({ websiteId, body, user }) => {
  const parsed = jobShape.safeParse(await body());
  if (!parsed.success) throw badRequest("Give the export a name, destination and format");
  const config = mergeConfig({}, parsed.data.config) as Record<string, unknown>;
  assertExportConfig(parsed.data.destination, config);
  const job = await prisma.pulseExportJob.create({
    data: {
      websiteId, name: parsed.data.name, destination: parsed.data.destination,
      format: parsed.data.format, enabled: parsed.data.enabled !== false,
      config: config as object,
    },
  });
  await audit(user, "export.job-create", websiteId, { jobId: job.id, destination: job.destination });
  return present(job);
}, { update: true });
