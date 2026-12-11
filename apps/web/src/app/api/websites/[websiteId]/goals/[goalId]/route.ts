import { deleteGoal, getGoal, updateGoal } from "@/server/analytics/reports";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, params }) => getGoal(websiteId, params.goalId));

export const POST = websiteRoute(
  async ({ websiteId, params, body }) => updateGoal(websiteId, params.goalId, await body()),
  { update: true },
);

export const DELETE = websiteRoute(
  async ({ websiteId, params }) => deleteGoal(websiteId, params.goalId),
  { update: true },
);
