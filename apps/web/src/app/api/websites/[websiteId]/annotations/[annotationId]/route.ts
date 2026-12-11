import { deleteAnnotation, getAnnotation, updateAnnotation } from "@/server/analytics/reports";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, params }) => getAnnotation(websiteId, params.annotationId));

export const POST = websiteRoute(
  async ({ websiteId, params, body }) => updateAnnotation(websiteId, params.annotationId, await body()),
  { update: true },
);

export const DELETE = websiteRoute(
  async ({ websiteId, params }) => deleteAnnotation(websiteId, params.annotationId),
  { update: true },
);
