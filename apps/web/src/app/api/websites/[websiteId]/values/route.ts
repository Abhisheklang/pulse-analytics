import { getValues } from "@/server/analytics";
import { websiteRoute } from "@/server/route";
export const GET = websiteRoute(async ({ websiteId, query }) => getValues(websiteId, query));
