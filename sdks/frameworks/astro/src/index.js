// Pulse for Astro. pulseIntegration returns an Astro integration that
// injects the tracker script into every page. createPulseClient and
// pageviewFromRequest cover server-side capture from endpoints and
// middleware. No cookies are read, set, or sent.

import { Pulse } from "@pulselytics/node";

export function createPulseClient(config) {
  return new Pulse({ userAgent: "pulse-astro-sdk/0.1.0", ...config });
}

function attr(value) {
  return String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}

export function pulseScriptTag(config = {}) {
  if (!config.websiteId) throw new Error("Pulse: websiteId is required");
  const baseUrl = String(config.baseUrl || "http://localhost:3000").replace(/\/+$/, "");
  const parts = [
    `src="${attr(config.scriptUrl || `${baseUrl}/script.js`)}"`,
    "defer",
    `data-website-id="${attr(config.websiteId)}"`,
    `data-host-url="${attr(baseUrl)}"`,
  ];
  if (config.tag) parts.push(`data-tag="${attr(config.tag)}"`);
  if (config.autoTrack === false) parts.push('data-auto-track="false"');
  if (config.autoPageview === false) parts.push('data-auto-pageview="false"');
  return `<script ${parts.join(" ")}></script>`;
}

export function pulseIntegration(config = {}) {
  const tag = pulseScriptTag(config);
  return {
    name: "@pulselytics/astro",
    hooks: {
      "astro:config:setup": ({ injectScript }) => {
        injectScript("page-inline", tag);
      },
    },
  };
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

export { Pulse };
export default pulseIntegration;
