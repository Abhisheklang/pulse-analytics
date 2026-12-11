import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { notFound } from "@/server/errors";
import { audit } from "@/server/pulse";

export const DELETE = websiteRoute(async ({ websiteId, params, user }) => {
  const rule = await prisma.pulseAlertRule.findFirst({
    where: { id: params.ruleId, websiteId },
  });
  if (!rule) throw notFound("Alert rule not found");
  await prisma.pulseAlertRule.delete({ where: { id: rule.id } });
  await audit(user, "alert.delete", websiteId, { ruleId: rule.id });
  return { ok: true };
}, { update: true });
