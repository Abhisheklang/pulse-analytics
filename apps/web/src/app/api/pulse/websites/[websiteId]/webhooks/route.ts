import { z } from "zod";
import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { badRequest } from "@/server/errors";
import { assertUrlShape, audit, newBadgeToken, webhookState } from "@/server/pulse";

export const GET = websiteRoute(async ({ websiteId }) => webhookState(websiteId),
  { update: true });

// One save covers the badge and the event webhook, since they share a
// screen. Fields that are not sent keep their current values.
export const PUT = websiteRoute(async ({ websiteId, body, user }) => {
  const parsed = z.object({
    badgeEnabled: z.boolean().optional(),
    rotateBadgeToken: z.boolean().optional(),
    url: z.string().trim().max(500).nullable().optional(),
    events: z.array(z.enum(["pageview", "event"])).optional(),
    secret: z.string().max(500).nullable().optional(),
    enabled: z.boolean().optional(),
  }).safeParse(await body());
  if (!parsed.success) throw badRequest("Check the badge and webhook fields");
  const data = parsed.data;

  const setting = await prisma.pulseSiteSetting.upsert({
    where: { websiteId }, create: { websiteId }, update: {},
  });
  if (data.badgeEnabled !== undefined || data.rotateBadgeToken) {
    await prisma.pulseSiteSetting.update({
      where: { websiteId },
      data: {
        ...(data.badgeEnabled !== undefined ? { badgeEnabled: data.badgeEnabled } : {}),
        ...(data.rotateBadgeToken || (data.badgeEnabled && !setting.badgeToken)
          ? { badgeToken: newBadgeToken() } : {}),
      },
    });
    await audit(user, "badge.update", websiteId, {
      enabled: data.badgeEnabled ?? setting.badgeEnabled,
      rotated: Boolean(data.rotateBadgeToken),
    });
  }

  if (data.url !== undefined) {
    if (!data.url) {
      await prisma.pulseWebhookConfig.deleteMany({ where: { websiteId } });
      await audit(user, "webhook.delete", websiteId, {});
    } else {
      assertUrlShape(data.url);
      const existing = await prisma.pulseWebhookConfig.findUnique({ where: { websiteId } });
      const secret = data.secret === undefined || data.secret === "••••••••"
        ? existing?.secret ?? null
        : data.secret || null;
      await prisma.pulseWebhookConfig.upsert({
        where: { websiteId },
        create: {
          websiteId, url: data.url,
          events: (data.events?.length ? data.events : ["pageview", "event"]).join(","),
          secret, enabled: data.enabled !== false,
        },
        update: {
          url: data.url,
          events: (data.events?.length ? data.events : ["pageview", "event"]).join(","),
          secret, enabled: data.enabled !== false,
        },
      });
      await audit(user, "webhook.update", websiteId, { enabled: data.enabled !== false });
    }
  }
  return webhookState(websiteId);
}, { update: true });

export const DELETE = websiteRoute(async ({ websiteId, user }) => {
  await prisma.pulseWebhookConfig.deleteMany({ where: { websiteId } });
  await audit(user, "webhook.delete", websiteId, {});
  return webhookState(websiteId);
}, { update: true });
