import { z } from "zod";
import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { badRequest } from "@/server/errors";
import { botFilterState } from "@/server/batch2";
import { audit } from "@/server/pulse";

export const GET = websiteRoute(async ({ websiteId }) => botFilterState(websiteId),
  { share: false });

export const PUT = websiteRoute(async ({ websiteId, body, user }) => {
  const parsed = z.object({ filterBots: z.boolean() }).safeParse(await body());
  if (!parsed.success) throw badRequest("Choose whether bot traffic is filtered");
  await prisma.pulseSiteSetting.upsert({
    where: { websiteId },
    create: { websiteId, filterBots: parsed.data.filterBots },
    update: { filterBots: parsed.data.filterBots },
  });
  await audit(user, "bot-filter.update", websiteId,
    { filterBots: parsed.data.filterBots });
  return botFilterState(websiteId);
}, { update: true });
