# Pulse for Remix

The package lives in this repo under `sdks/frameworks/remix` and
is not published to npm yet, so install it from a local path or
workspace. It builds on the Node SDK in `sdks/node`.

## Usage

Track client transitions from the root route:

```jsx
import { useEffect } from "react";
import { useLocation } from "@remix-run/react";
import { createPulseClient, trackLocationChange } from "@pulselytics/remix";

const pulse = createPulseClient({
  websiteId: "your-website-id",
  baseUrl: "https://pulse.example.com",
});

export default function App() {
  const location = useLocation();
  useEffect(() => {
    trackLocationChange(pulse, location);
  }, [location]);
  return <Outlet />;
}
```

Server-side capture from a loader or action:

```js
import { pageviewFromRequest } from "@pulselytics/remix";

pageviewFromRequest(pulse, request);
pulse.track("signup", { plan: "pro" });
await pulse.flush();
```

To forward tracker payloads from your own domain, add a resource route:

```js
import { createPulseResourceRoute } from "@pulselytics/remix";

export const action = createPulseResourceRoute({
  websiteId: "your-website-id",
  baseUrl: "https://pulse.example.com",
});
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
