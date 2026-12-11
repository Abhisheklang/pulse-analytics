import { z } from "zod";
import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { badRequest } from "@/server/errors";
import { audit, revenueReport } from "@/server/pulse";

export const GET = websiteRoute(async ({ website, query }) =>
  revenueReport({ id: website.id, resetAt: website.resetAt }, query));

export const PUT = websiteRoute(async ({ website, body, user }) => {
  const parsed = z.object({
    currency: z.string().trim().regex(/^[A-Za-z]{3}$/),
  }).safeParse(await body());
  if (!parsed.success) throw badRequest("Currency is a three letter code like USD");
  const currency = parsed.data.currency.toUpperCase();
  await prisma.pulseSiteSetting.upsert({
    where: { websiteId: website.id },
    create: { websiteId: website.id, revenueCurrency: currency },
    update: { revenueCurrency: currency },
  });
  await audit(user, "revenue.currency", website.id, { currency });
  return revenueReport({ id: website.id, resetAt: website.resetAt }, new URLSearchParams());
}, { update: true });
