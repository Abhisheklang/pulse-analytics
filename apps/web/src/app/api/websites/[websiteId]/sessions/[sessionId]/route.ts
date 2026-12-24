import { deleteSession, getSession } from "@/server/analytics/traffic";
import { websiteRoute } from "@/server/route";

// Session detail carries distinct ids and custom properties, so share
// links do not reach it; aggregates stay share-readable.
export const GET = websiteRoute(async ({ websiteId, params }) =>
  getSession(websiteId, params.sessionId), { share: false });

export const DELETE = websiteRoute(
  async ({ websiteId, params }) => deleteSession(websiteId, params.sessionId),
  { update: true },
);
