import { createGoal, listGoals } from "@/server/analytics/reports";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId }) => listGoals(websiteId));

export const POST = websiteRoute(
  async ({ websiteId, user, body }) => createGoal(websiteId, user.id, await body()),
  { update: true },
);
