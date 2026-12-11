import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { notFound } from "@/server/errors";
import { buildDigest, nextDigestSend, reportDays } from "@/server/pulse";

// Preview builds the exact text and CSV the next send would carry,
// without delivering anything or writing history.
export const GET = websiteRoute(async ({ websiteId, params }) => {
  const schedule = await prisma.pulseReportSchedule.findFirst({
    where: { id: params.scheduleId, websiteId },
  });
  if (!schedule) throw notFound("Digest schedule not found");
  const days = reportDays(schedule.frequency);
  const digest = await buildDigest(websiteId, days);
  return {
    scheduleId: schedule.id,
    subject: schedule.frequency === "monthly"
      ? `${digest.summary.websiteName || "Website"} monthly report`
      : `Pulse digest: ${schedule.name}`,
    format: schedule.format,
    frequency: schedule.frequency,
    nextSendAt: schedule.enabled
      ? nextDigestSend(schedule)?.toISOString() ?? null : null,
    text: digest.text,
    csv: digest.csv,
    summary: digest.summary,
  };
}, { update: true });
