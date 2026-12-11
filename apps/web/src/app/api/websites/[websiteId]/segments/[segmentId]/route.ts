import { deleteSegment, getSegment, updateSegment } from "@/server/analytics/segments";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, params }) =>
  getSegment(websiteId, params.segmentId));

export const POST = websiteRoute(
  async ({ websiteId, params, body }) => updateSegment(websiteId, params.segmentId, await body()),
  { update: true },
);

export const DELETE = websiteRoute(
  async ({ websiteId, params }) => deleteSegment(websiteId, params.segmentId),
  { update: true },
);
