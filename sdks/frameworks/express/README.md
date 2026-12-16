# Pulse for Express

The package lives in this repo under `sdks/frameworks/express` and
is not published to npm yet, so install it from a local path or
workspace. It builds on the Node SDK in `sdks/node`.

## Usage

```js
import express from "express";
import { pulseMiddleware, pulseErrorHandler } from "@pulselytics/express";

const app = express();
const pulse = pulseMiddleware({
  websiteId: "your-website-id",
  baseUrl: "https://pulse.example.com",
});
app.use(pulse);
app.use(pulseErrorHandler({ pulse: pulse.pulse }));
```

The middleware records a pageview when each GET response finishes, with
the status code and duration. Pass a `skip(req, res)` function to
exclude routes, for example health checks. The error handler records a
`server-error` event and passes the error to the next handler.

The client is on `pulse.pulse` for manual calls:

```js
pulse.pulse.track("signup", { plan: "pro" });
pulse.pulse.revenue(49, { currency: "USD" });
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
