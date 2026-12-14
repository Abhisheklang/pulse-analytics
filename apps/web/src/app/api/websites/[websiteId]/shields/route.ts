import { addShield, listShields, removeShield } from "@/server/shields";
import { websiteRoute } from "@/server/route";

// Shield rules can hold the owner's own addresses, so share links never
// see them and only people who can update the website can change them.
export const GET = websiteRoute(
  async ({ websiteId }) => ({ rules: await listShields(websiteId) }),
  { share: false },
);

export const POST = websiteRoute(
  async ({ websiteId, body }) => addShield(websiteId, await body()),
  { update: true },
);

export const DELETE = websiteRoute(
  async ({ websiteId, body }) => removeShield(websiteId, String((await body()).id || "")),
  { update: true },
);
