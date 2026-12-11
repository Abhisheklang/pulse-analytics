import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { notFound } from "@/server/errors";
import { campaignLinks } from "@/server/batch2";
import { audit } from "@/server/pulse";

export const DELETE = websiteRoute(async ({ websiteId, params, user }) => {
  const link = await prisma.pulseCampaignLink.findFirst({
    where: { id: params.linkId, websiteId },
  });
  if (!link) throw notFound("Campaign link not found");
  await prisma.pulseCampaignLink.delete({ where: { id: link.id } });
  await audit(user, "campaign-link.delete", websiteId, { linkId: link.id });
  return campaignLinks(websiteId);
}, { update: true });
