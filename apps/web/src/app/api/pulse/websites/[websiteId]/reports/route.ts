import { z } from "zod";
import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { badRequest, notFound } from "@/server/errors";
import { audit, presentReportSchedule, validTimezone, validateChannelInput } from "@/server/pulse";

export const GET = websiteRoute(async ({ websiteId }) => {
  const [schedules, logs] = await Promise.all([
    prisma.pulseReportSchedule.findMany({
      take: 1000, where: { websiteId }, orderBy: { createdAt: "asc" } }),
    prisma.pulseReportLog.findMany({
      where: { websiteId }, orderBy: { createdAt: "desc" }, take: 30,
    }),
  ]);
  return {
    schedules: schedules.map(presentReportSchedule),
    logs: logs.map((log) => ({
      id: log.id, scheduleId: log.scheduleId, summary: log.summary,
      delivered: log.delivered, channel: log.channel,
      deliveryStatus: log.deliveryStatus, createdAt: log.createdAt.toISOString(),
    })),
  };
}, { update: true });

export const POST = websiteRoute(async ({ websiteId, body, user }) => {
  const raw = await body();
  const parsed = z.object({
    name: z.string().trim().min(1).max(100),
    frequency: z.enum(["daily", "weekly", "monthly"]),
    sendWeekday: z.number().int().min(0).max(6).optional(),
    sendDayOfMonth: z.number().int().min(1).max(31).optional(),
    format: z.enum(["text", "pdf"]).optional(),
    sendHour: z.number().int().min(0).max(23).optional(),
    timezone: z.string().min(1).max(60).optional(),
    channel: z.string(),
    channelTarget: z.string(),
    channelSecret: z.string().nullable().optional(),
  }).safeParse(raw);
  if (!parsed.success) throw badRequest("Check the digest fields");
  const timezone = parsed.data.timezone || "UTC";
  if (!validTimezone(timezone)) throw badRequest("That timezone is not recognised");
  const channel = validateChannelInput(raw);
  const format = parsed.data.format
    || (parsed.data.frequency === "monthly" ? "pdf" : "text");
  if (format === "pdf" && channel.channel !== "email") {
    throw badRequest("PDF reports are delivered by email. Choose email, or use the text format");
  }
  const schedule = await prisma.pulseReportSchedule.create({
    data: {
      websiteId, name: parsed.data.name, frequency: parsed.data.frequency,
      sendWeekday: parsed.data.sendWeekday ?? 1,
      sendDayOfMonth: parsed.data.sendDayOfMonth ?? 1,
      format,
      sendHour: parsed.data.sendHour ?? 9,
      timezone,
      channel: channel.channel, channelTarget: channel.channelTarget,
      channelSecret: channel.channelSecret || null,
    },
  });
  await audit(user, "report.create", websiteId, { scheduleId: schedule.id });
  return presentReportSchedule(schedule);
}, { update: true });

// Delete removes one schedule, named by id in the body or query.
export const DELETE = websiteRoute(async ({ websiteId, body, query, user }) => {
  const raw = await body().catch(() => ({}));
  const id = String((raw as Record<string, unknown>).id || query.get("id") || "");
  const schedule = await prisma.pulseReportSchedule.findFirst({ where: { id, websiteId } });
  if (!schedule) throw notFound("Digest schedule not found");
  await prisma.pulseReportSchedule.delete({ where: { id: schedule.id } });
  await audit(user, "report.delete", websiteId, { scheduleId: schedule.id });
  return { ok: true };
}, { update: true });

// Pause or resume one schedule by id.
export const PUT = websiteRoute(async ({ websiteId, body, user }) => {
  const raw = await body();
  const id = String(raw.id || "");
  const schedule = await prisma.pulseReportSchedule.findFirst({ where: { id, websiteId } });
  if (!schedule) throw notFound("Digest schedule not found");
  const enabled = typeof raw.enabled === "boolean" ? raw.enabled : !schedule.enabled;
  const updated = await prisma.pulseReportSchedule.update({
    where: { id: schedule.id }, data: { enabled },
  });
  await audit(user, enabled ? "report.enable" : "report.disable", websiteId, { scheduleId: schedule.id });
  return presentReportSchedule(updated);
}, { update: true });
