import { deleteFunnel, getFunnel, updateFunnel } from "@/server/analytics/reports";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, params }) => getFunnel(websiteId, params.funnelId));

export const POST = websiteRoute(
  async ({ websiteId, params, body }) => updateFunnel(websiteId, params.funnelId, await body()),
  { update: true },
);

export const DELETE = websiteRoute(
  async ({ websiteId, params }) => deleteFunnel(websiteId, params.funnelId),
  { update: true },
);
