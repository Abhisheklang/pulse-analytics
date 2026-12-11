import { createSegment, listSegments } from "@/server/analytics/segments";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, query }) => listSegments(websiteId, query));

export const POST = websiteRoute(
  async ({ websiteId, body }) => createSegment(websiteId, await body()),
  { update: true },
);
