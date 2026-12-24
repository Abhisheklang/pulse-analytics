import { sessionProperties } from "@/server/analytics/traffic";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, params }) =>
  sessionProperties(websiteId, params.sessionId), { share: false });
