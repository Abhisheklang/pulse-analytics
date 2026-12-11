import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { badRequest } from "@/server/errors";
import { audit } from "@/server/wave5";
import { runRetentionForWebsite } from "@/server/pulse";

// Manual retention cleanup. The scheduler runs the same code on its
// interval for websites with automatic deletion switched on.
export const POST = websiteRoute(async ({ websiteId, user }) => {
  const setting = await prisma.pulseSiteSetting.findUnique({ where: { websiteId } });
  const days = setting?.retentionDays || 0;
  if (!days) throw badRequest("Set a retention period before running cleanup");
  const { cutoff, deleted } = await runRetentionForWebsite(websiteId, days);
  await audit(user, "privacy.cleanup", websiteId, {
    retentionDays: days, automatic: false, ...deleted,
  });
  return { ok: true, cutoff: cutoff.toISOString(), deleted };
}, { update: true });
