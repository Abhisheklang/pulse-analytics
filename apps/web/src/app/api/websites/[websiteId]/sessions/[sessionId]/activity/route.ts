import { sessionActivity } from "@/server/analytics/traffic";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, params, query }) =>
  sessionActivity(websiteId, params.sessionId, query), { share: false });
