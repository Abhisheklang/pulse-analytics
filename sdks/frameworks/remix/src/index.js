// Pulse for Remix. trackLocationChange covers client transitions,
// pageviewFromRequest covers loaders and actions, and
// createPulseResourceRoute returns a resource route action that
// forwards tracker payloads from your own domain. No cookies are read,
// set, or forwarded.

import { Pulse } from "@pulselytics/node";

export function createPulseClient(config) {
  return new Pulse({ userAgent: "pulse-remix-sdk/0.1.0", ...config });
}

// Call from a useEffect on location change in the root route.
export function trackLocationChange(pulse, location, options = {}) {
  const path = typeof location === "string"
    ? location
    : `${location.pathname || "/"}${location.search || ""}`;
  return pulse.pageview({
    url: path,
    title: options.title
      || (typeof document !== "undefined" ? document.title : undefined),
    hostname: options.hostname
      || (typeof location === "object" && location.hostname)
      || (typeof window !== "undefined" ? window.location.hostname : undefined),
    referrer: options.referrer,
    data: options.data,
  });
}

export function pageviewFromRequest(pulse, request, options = {}) {
  const headers = request && request.headers;
  const get = (name) => (headers && typeof headers.get === "function"
    ? headers.get(name) || undefined : undefined);
  return pulse.pageview({
    url: options.url || (request && request.url) || "/",
    title: options.title,
    referrer: get("referer"),
    language: get("accept-language")?.split(",")[0],
    status: options.status,
    data: options.data,
  });
}

// Resource route: export const action = createPulseResourceRoute(cfg).
export function createPulseResourceRoute(config = {}) {
  const baseUrl = String(config.baseUrl || "http://localhost:3000").replace(/\/+$/, "");
  const fetchImpl = config.fetchImpl || globalThis.fetch;
  return async function action({ request }) {
    const body = await request.text();
    const upstream = await fetchImpl(`${baseUrl}/api/send`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": request.headers.get("user-agent") || "pulse-remix-sdk/0.1.0",
        ...(config.apiKey ? { "x-pulse-api-key": config.apiKey } : {}),
      },
      body,
      credentials: "omit",
    });
    return new Response(await upstream.text(), {
      status: upstream.status,
      headers: { "content-type": "application/json" },
    });
  };
}

export { Pulse };
export default createPulseClient;
