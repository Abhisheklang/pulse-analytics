import { createAnnotation, listAnnotations } from "@/server/analytics/reports";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, query }) => listAnnotations(websiteId, query));

export const POST = websiteRoute(
  async ({ websiteId, user, body }) => createAnnotation(websiteId, user.id, await body()),
  { update: true },
);
