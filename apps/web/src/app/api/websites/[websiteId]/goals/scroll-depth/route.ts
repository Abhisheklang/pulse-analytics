import {
  addScrollGoal, removeScrollGoal, scrollGoalStats,
} from "@/server/scroll-goals";
import { websiteRoute } from "@/server/route";

export const GET = websiteRoute(async ({ websiteId, query }) => {
  const days = Math.min(365, Math.max(1, Number(query.get("days")) || 30));
  return scrollGoalStats(websiteId, days);
}, { share: false });

export const POST = websiteRoute(
  async ({ websiteId, body }) => addScrollGoal(websiteId, await body()),
  { update: true },
);

export const DELETE = websiteRoute(
  async ({ websiteId, body }) => removeScrollGoal(websiteId, String((await body()).id || "")),
  { update: true },
);
