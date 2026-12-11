import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { badRequest, notFound } from "@/server/errors";
import { audit, runExportJob } from "@/server/wave5";

export const POST = websiteRoute(async ({ websiteId, params, user }) => {
  const job = await prisma.pulseExportJob.findFirst({
    where: { id: params.jobId, websiteId },
  });
  if (!job) throw notFound("Export job not found");
  if (!job.enabled) throw badRequest("This export is switched off. Switch it on to run it.");
  const log = await runExportJob(job);
  await audit(user, "export.run", websiteId, {
    jobId: job.id, rowsExported: log.rowsExported, status: log.status,
  });
  return {
    id: log.id, jobId: log.jobId, destination: log.destination, format: log.format,
    rowsExported: log.rowsExported, bytes: log.bytes, status: log.status,
    error: log.error, fileName: log.fileName,
    createdAt: log.createdAt.toISOString(),
  };
}, { update: true });
