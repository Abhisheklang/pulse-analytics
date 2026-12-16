# Pulse for Astro

The package lives in this repo under `sdks/frameworks/astro` and
is not published to npm yet, so install it from a local path or
workspace. It builds on the Node SDK in `sdks/node`.

## Usage

Add the integration in `astro.config.mjs`:

```js
import { defineConfig } from "astro/config";
import pulse from "@pulselytics/astro";

export default defineConfig({
  integrations: [pulse({
    websiteId: "your-website-id",
    baseUrl: "https://pulse.example.com",
  })],
});
```

The integration injects the tracker script into every page. For
server-side capture from an endpoint or middleware:

```js
import { createPulseClient, pageviewFromRequest } from "@pulselytics/astro";

const pulse = createPulseClient({
  websiteId: "your-website-id",
  baseUrl: "https://pulse.example.com",
});

pageviewFromRequest(pulse, request);
pulse.track("signup", { plan: "pro" });
await pulse.flush();
```

If you would rather place the tag yourself, `pulseScriptTag(config)`
returns the script tag as a string.

## Configuration

The wrapper takes the same options as the Node SDK: `websiteId`
(required), `baseUrl` (default `http://localhost:3000`, set it to your
Pulse instance), optional `apiKey`, `optOut`, batching, timeout and
retry settings. The full table is in `sdks/node/README.md`.

Every capture method from the Node SDK is available on the client this
wrapper returns: pageview, event, identify, group, revenue, AI
generation, flag evaluation and opt-out. Revenue is an event with a
`revenue` amount and `currency`; there is no payment provider sync.

No cookies are read, set, or forwarded. The session cache token is kept
in memory only. When a visitor opts out, the queue is dropped and
nothing is sent.
