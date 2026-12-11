import { z } from "zod";
import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { badRequest } from "@/server/errors";
import { buildCampaignUrl, campaignLinks } from "@/server/batch2";
import { audit } from "@/server/pulse";

export const GET = websiteRoute(async ({ websiteId }) => campaignLinks(websiteId),
  { share: false });

export const POST = websiteRoute(async ({ websiteId, body, user }) => {
  const parsed = z.object({
    name: z.string().trim().min(1).max(100),
    url: z.string().trim().min(1).max(500),
    source: z.string().trim().min(1).max(120),
    medium: z.string().trim().min(1).max(120),
    campaign: z.string().trim().min(1).max(120),
    term: z.string().trim().max(120).nullable().optional(),
    content: z.string().trim().max(120).nullable().optional(),
  }).safeParse(await body());
  if (!parsed.success) throw badRequest("Check the campaign link fields");
  const url = buildCampaignUrl(parsed.data);
  const link = await prisma.pulseCampaignLink.create({
    data: {
      websiteId, name: parsed.data.name, url,
      source: parsed.data.source, medium: parsed.data.medium,
      campaign: parsed.data.campaign,
      term: parsed.data.term || null, content: parsed.data.content || null,
      createdBy: user.id || null,
    },
  });
  await audit(user, "campaign-link.create", websiteId, { linkId: link.id });
  return { ...(await campaignLinks(websiteId)), createdId: link.id };
}, { update: true });
