import { websiteRoute } from "@/server/route";
import { anomalyNote } from "@/server/pulse";

// One plain line on whether the last 24 hours look unusual. Read-only, so
// share links see the same note as the signed-in overview.
export const GET = websiteRoute(async ({ websiteId }) => anomalyNote(websiteId));
