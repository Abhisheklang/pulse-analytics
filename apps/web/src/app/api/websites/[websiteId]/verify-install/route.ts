import { verifyInstall } from "@/server/install-check";
import { websiteRoute } from "@/server/route";

// This makes the server fetch a page, so it needs update rights, not
// just a view of the reports. The fetch itself is guarded in
// install-check through netguard.
export const POST = websiteRoute(
  async ({ website, body }) => verifyInstall(website, await body()),
  { update: true },
);
