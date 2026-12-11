import { readFile } from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import { getWebsiteForUser, requireUser } from "@/server/auth";
import { prisma } from "@/server/db";
import { errorResponse, notFound } from "@/server/errors";
import { audit, exportSinkDir } from "@/server/wave5";

type Ctx = { params: Promise<{ websiteId: string; jobId: string }> };

// Download one local export file. The file must belong to a run of this
// job on this website, the caller needs update rights, and the name is
// reduced to a plain file name inside the export folder, so a crafted
// name cannot walk out of it. Share links never reach this route.
export async function GET(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req);
    const { websiteId, jobId } = await ctx.params;
    const website = await getWebsiteForUser(user, websiteId, true);
    if (!website) throw notFound("Website not found");
    const job = await prisma.pulseExportJob.findFirst({
      where: { id: jobId, websiteId },
    });
    if (!job) throw notFound("Export job not found");
    const wanted = new URL(req.url).searchParams.get("file") || "";
    const log = await prisma.pulseExportLog.findFirst({
      where: {
        jobId, websiteId, destination: "local", status: "written",
        ...(wanted ? { fileName: wanted } : {}),
      },
      orderBy: { createdAt: "desc" },
    });
    if (!log?.fileName) throw notFound("Export file not found");
    const safeName = path.basename(log.fileName);
    if (safeName !== log.fileName || !/^[A-Za-z0-9._-]+$/.test(safeName)) {
      throw notFound("Export file not found");
    }
    const body = await readFile(path.join(exportSinkDir(), safeName)).catch(() => null);
    if (!body) throw notFound("Export file not found on this server");
    await audit(user, "export.download", websiteId, { jobId, fileName: safeName });
    return new NextResponse(new Uint8Array(body), {
      headers: {
        "content-type": safeName.endsWith(".csv") ? "text/csv" : "application/x-ndjson",
        "content-disposition": `attachment; filename="${safeName}"`,
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
