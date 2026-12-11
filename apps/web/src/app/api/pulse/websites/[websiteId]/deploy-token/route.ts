import { websiteRoute } from "@/server/route";
import {
  deployWebhookState, revokeDeployToken, rotateDeployToken,
} from "@/server/batch2";

export const GET = websiteRoute(async ({ websiteId }) =>
  deployWebhookState(websiteId), { update: true });

export const POST = websiteRoute(async ({ websiteId, user }) =>
  rotateDeployToken(user, websiteId), { update: true });

export const DELETE = websiteRoute(async ({ websiteId, user }) =>
  revokeDeployToken(user, websiteId), { update: true });
