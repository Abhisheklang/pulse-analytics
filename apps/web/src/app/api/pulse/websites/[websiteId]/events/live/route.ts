import { websiteRoute } from "@/server/route";
import { liveEvents } from "@/server/pulse";

export const GET = websiteRoute(async ({ websiteId, query }) => liveEvents(websiteId, query), { share: false });
