import { deleteSession, getSession } from "@/server/analytics/traffic";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, params }) =>
  getSession(websiteId, params.sessionId));

export const DELETE = websiteRoute(
  async ({ websiteId, params }) => deleteSession(websiteId, params.sessionId),
  { update: true },
);
