import { z } from "zod";
import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { badRequest, notFound } from "@/server/errors";
import { audit, presentAlertRule, validateChannelInput } from "@/server/pulse";

export const GET = websiteRoute(async ({ websiteId }) => {
  const [rules, logs] = await Promise.all([
    prisma.pulseAlertRule.findMany({
      take: 1000, where: { websiteId }, orderBy: { createdAt: "asc" } }),
    prisma.pulseAlertLog.findMany({
      where: { websiteId }, orderBy: { createdAt: "desc" }, take: 40,
    }),
  ]);
  return {
    rules: rules.map(presentAlertRule),
    logs: logs.map((log) => ({
      id: log.id, ruleId: log.ruleId, fired: log.fired, message: log.message,
      currentValue: log.currentValue, baselineValue: log.baselineValue,
      delivered: log.delivered, channel: log.channel,
      deliveryStatus: log.deliveryStatus, createdAt: log.createdAt.toISOString(),
    })),
  };
}, { update: true });

const ruleShape = z.object({
  name: z.string().trim().min(1).max(100),
  metric: z.enum(["pageviews", "visitors"]),
  condition: z.enum(["spike", "drop", "above", "below", "nodata"]),
  threshold: z.number().min(0).max(1000000),
  windowHours: z.number().int().min(1).max(720),
  cooldownMinutes: z.number().int().min(0).max(43200).optional(),
  channel: z.string(),
  channelTarget: z.string(),
  channelSecret: z.string().nullable().optional(),
});

export const POST = websiteRoute(async ({ websiteId, body, user }) => {
  const raw = await body();
  const parsed = ruleShape.safeParse(raw);
  if (!parsed.success) throw badRequest("Check the alert rule fields");
  const channel = validateChannelInput(raw);
  const rule = await prisma.pulseAlertRule.create({
    data: {
      websiteId, name: parsed.data.name, metric: parsed.data.metric,
      condition: parsed.data.condition, threshold: parsed.data.threshold,
      windowHours: parsed.data.windowHours,
      cooldownMinutes: parsed.data.cooldownMinutes ?? 1440,
      channel: channel.channel, channelTarget: channel.channelTarget,
      channelSecret: channel.channelSecret || null,
    },
  });
  await audit(user, "alert.create", websiteId, { ruleId: rule.id, channel: rule.channel });
  return presentAlertRule(rule);
}, { update: true });

// Toggle one rule on or off, or change its cooldown, by id. The rest of a
// rule is not edited in place; changing it means deleting and recreating.
export const PUT = websiteRoute(async ({ websiteId, body, user }) => {
  const raw = await body();
  const id = String(raw.id || "");
  const rule = await prisma.pulseAlertRule.findFirst({ where: { id, websiteId } });
  if (!rule) throw notFound("Alert rule not found");
  const cooldown = raw.cooldownMinutes === undefined ? undefined
    : z.number().int().min(0).max(43200).safeParse(raw.cooldownMinutes);
  // No enabled and no cooldown keeps the old toggle behaviour.
  const enabled = typeof raw.enabled === "boolean" ? raw.enabled
    : cooldown ? rule.enabled : !rule.enabled;
  if (cooldown && !cooldown.success) throw badRequest("Cooldown must be between 0 and 43200 minutes");
  const updated = await prisma.pulseAlertRule.update({
    where: { id: rule.id },
    data: { enabled, ...(cooldown ? { cooldownMinutes: cooldown.data } : {}) },
  });
  await audit(user, cooldown ? "alert.cooldown" : enabled ? "alert.enable" : "alert.disable",
    websiteId, { ruleId: rule.id, ...(cooldown ? { cooldownMinutes: cooldown.data } : {}) });
  return presentAlertRule(updated);
}, { update: true });
