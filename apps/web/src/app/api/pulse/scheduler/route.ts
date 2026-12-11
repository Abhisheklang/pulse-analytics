import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { badRequest, errorResponse, readJson } from "@/server/errors";
import {
  audit, requireAdmin, runSchedulerJob, SCHEDULER_JOBS, schedulerState,
  type SchedulerJob,
} from "@/server/pulse";

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    return NextResponse.json(await schedulerState());
  } catch (error) { return errorResponse(error); }
}

export async function PUT(req: Request) {
  try {
    const user = await requireAdmin(req);
    const interval = z.number().int().min(1).max(10080).optional();
    const body = z.object({
      enabled: z.boolean().optional(),
      alertsIntervalMinutes: interval,
      reportsIntervalMinutes: interval,
      uptimeIntervalMinutes: interval,
      retentionIntervalMinutes: interval,
    }).safeParse(await readJson(req));
    if (!body.success) throw badRequest("Intervals are whole minutes between 1 and a week");
    await prisma.pulseSchedulerConfig.upsert({
      where: { id: 1 }, create: { id: 1, ...body.data }, update: body.data,
    });
    await audit(user, "scheduler.update", null, body.data as Record<string, unknown>);
    return NextResponse.json(await schedulerState());
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request) {
  try {
    const user = await requireAdmin(req);
    const body = z.object({ job: z.string() }).safeParse(await readJson(req));
    if (!body.success || !(SCHEDULER_JOBS as readonly string[]).includes(body.data.job)) {
      throw badRequest("Choose a job to run: alerts, reports, uptime or retention");
    }
    const result = await runSchedulerJob(body.data.job as SchedulerJob, `admin-${user.id}`);
    await audit(user, "scheduler.run", null, { job: body.data.job });
    return NextResponse.json({ result, state: await schedulerState() });
  } catch (error) { return errorResponse(error); }
}
