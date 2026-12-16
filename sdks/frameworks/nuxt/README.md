# Pulse for Nuxt

The package lives in this repo under `sdks/frameworks/nuxt` and
is not published to npm yet, so install it from a local path or
workspace. It builds on the Node SDK in `sdks/node`.

## Usage

Register the plugin in `plugins/pulse.client.js`:

```js
import { createPulsePlugin } from "@pulselytics/nuxt";

export default defineNuxtPlugin(createPulsePlugin({
  websiteId: "your-website-id",
  baseUrl: "https://pulse.example.com",
}));
```

The plugin provides `$pulse` and tracks a pageview on every route
change. Use it anywhere:

```js
const { $pulse } = useNuxtApp();
$pulse.track("signup", { plan: "pro" });
$pulse.identify("user-123", { plan: "pro" });
```

To forward tracker payloads from your own domain, add
`server/api/pulse.post.js`:

```js
import { createPulseServerHandler } from "@pulselytics/nuxt";

const handler = createPulseServerHandler({
  websiteId: "your-website-id",
  baseUrl: "https://pulse.example.com",
});
export default defineEventHandler((event) => handler(event, readBody));
```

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
