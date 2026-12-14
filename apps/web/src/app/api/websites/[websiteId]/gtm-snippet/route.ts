import { gtmSnippet } from "@/server/install-check";
import { assertUrlShape } from "@/server/netguard";
import { websiteRoute } from "@/server/route";

// The Google Tag Manager version of the install snippet, with the steps
// to paste it in. The origin defaults to wherever this request arrived;
// a caller behind a proxy can pass their public origin instead, and it
// is checked the same way any outbound address is.
export const GET = websiteRoute(async ({ req, websiteId, query }) => {
  const requested = query.get("origin");
  const origin = requested
    ? assertUrlShape(requested).origin
    : new URL(req.url).origin;
  return gtmSnippet(origin, websiteId, {
    hashRouting: query.get("hashRouting") === "true",
  });
}, { share: false });
