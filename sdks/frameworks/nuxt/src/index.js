// Pulse for Nuxt. createPulsePlugin returns a Nuxt plugin function
// that provides $pulse and, when a router is available, tracks a
// pageview on every route change. createPulseServerHandler is a Nitro
// style handler for server/api/pulse.post.js that forwards tracker
// payloads from your own domain. No cookies are read, set, or sent.

import { Pulse } from "@pulselytics/node";

export function createPulseClient(config) {
  return new Pulse({ userAgent: "pulse-nuxt-sdk/0.1.0", ...config });
}

export function createPulsePlugin(config = {}) {
  const pulse = createPulseClient(config);
  return function pulsePlugin(nuxtApp) {
    const router = config.router
      || (nuxtApp && nuxtApp.$router)
      || (nuxtApp && nuxtApp.vueApp && nuxtApp.vueApp.config
        && nuxtApp.vueApp.config.globalProperties.$router);
    if (router && typeof router.afterEach === "function"
      && config.autoPageview !== false) {
      router.afterEach((to) => {
        pulse.pageview({
          url: (to && (to.fullPath || to.path)) || "/",
          title: typeof document !== "undefined" ? document.title : undefined,
          hostname: typeof location !== "undefined" ? location.hostname : undefined,
        });
      });
    }
    if (nuxtApp && typeof nuxtApp.provide === "function") {
      nuxtApp.provide("pulse", pulse);
    }
    return { provide: { pulse } };
  };
}

// Nitro handler: export default createPulseServerHandler({ baseUrl }).
// Accepts an h3 event (readBody provided by the caller) or a plain
// object with a body, so it stays testable outside Nuxt.
export function createPulseServerHandler(config = {}) {
  const baseUrl = String(config.baseUrl || "http://localhost:3000").replace(/\/+$/, "");
  const fetchImpl = config.fetchImpl || globalThis.fetch;
  return async function handler(event, readBody) {
    const body = typeof readBody === "function"
      ? await readBody(event)
      : (event && event.body);
    const upstream = await fetchImpl(`${baseUrl}/api/send`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": "pulse-nuxt-sdk/0.1.0",
        ...(config.apiKey ? { "x-pulse-api-key": config.apiKey } : {}),
      },
      body: typeof body === "string" ? body : JSON.stringify(body || {}),
      credentials: "omit",
    });
    return upstream.json().catch(() => ({}));
  };
}

export { Pulse };
export default createPulsePlugin;
