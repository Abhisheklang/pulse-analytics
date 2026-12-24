import { eventDataById } from "@/server/analytics/traffic";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, params }) =>
  eventDataById(websiteId, params.eventId), { share: false });
