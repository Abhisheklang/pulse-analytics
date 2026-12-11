import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { notFound } from "@/server/errors";
import { audit, sendReportSchedule } from "@/server/pulse";

export const POST = websiteRoute(async ({ websiteId, params, user }) => {
  const schedule = await prisma.pulseReportSchedule.findFirst({
    where: { id: params.scheduleId, websiteId },
  });
  if (!schedule) throw notFound("Digest schedule not found");
  const result = await sendReportSchedule(schedule);
  await audit(user, "report.send", websiteId, { scheduleId: schedule.id, delivered: result.delivered });
  return result;
}, { update: true });
