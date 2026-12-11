import { createFunnel, listFunnels } from "@/server/analytics/reports";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId }) => listFunnels(websiteId));

export const POST = websiteRoute(
  async ({ websiteId, user, body }) => createFunnel(websiteId, user.id, await body()),
  { update: true },
);
