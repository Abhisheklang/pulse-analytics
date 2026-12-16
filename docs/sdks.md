# SDKs

Pulse has client libraries for the common server, mobile and framework
stacks. They all send to the same ingestion API as the script tag, so
SDK traffic lands in the same reports. The packages live in the `sdks/`
folder of this repo and are not published to package registries yet;
each folder README covers installing from a local path.

## Pick one

| Stack | Folder | Notes |
| --- | --- | --- |
| Node | `sdks/node` | Node 18+, no dependencies |
| Python | `sdks/python` | Python 3.9+, standard library only |
| Ruby | `sdks/ruby` | Ruby 3.0+, standard library only |
| Rust | `sdks/rust` | serde_json and ureq |
| Java | `sdks/java` | Java 17+, JDK only |
| Swift | `sdks/swift` | SwiftPM, iOS 15+ and macOS 12+ |
| Kotlin | `sdks/kotlin` | Kotlin JVM and Android, JDK only |
| React Native | `sdks/react-native` | Screen views, background flush, persisted opt-out |
| Flutter | `sdks/flutter` | Screen views, http package |
| Next.js | `sdks/frameworks/nextjs` | Script props, request pageviews, proxy route |
| Nuxt | `sdks/frameworks/nuxt` | Plugin with route pageviews, Nitro handler |
| Astro | `sdks/frameworks/astro` | Integration that injects the tracker |
| Remix | `sdks/frameworks/remix` | Location tracking, loader pageviews, resource route |
| Express | `sdks/frameworks/express` | Pageview middleware, error handler |

## Configuration

Every SDK takes the same options, with naming adjusted per language:

| Option | Default | Notes |
| --- | --- | --- |
| `websiteId` | required | The website id from your Pulse dashboard. |
| `baseUrl` | `http://localhost:3000` | Your Pulse instance. Set it to the public address in production. |
| `apiKey` | none | Optional. Sent as `x-pulse-api-key` and a bearer token when set. Ingestion does not require it. |
| `optOut` | `false` | Start opted out. Switching opt-out on at runtime drops the queue. |
| `flushAt` | `20` | Queue size that triggers a send. |
| Flush interval | 5 seconds | Timer send. Zero means send only on `flush()`. |
| Timeout | 5 seconds | Per request. |
| `maxRetries` | `3` | Retries on network errors, timeouts, HTTP 429 and 5xx, with exponential backoff. |

## Capture methods

The method names follow each language, the behaviour is the same:

- **Pageview** (screen view on mobile): url or screen path, title,
  referrer, hostname, status.
- **Event**: a name plus a data object.
- **Identify**: a distinct id plus properties. Later calls carry the
  same distinct id.
- **Group**: a group type and id, for example a company. Sends a
  `group-identify` event and attaches the group fields to later events.
- **Revenue**: an amount and currency, recorded by the server as a
  revenue row. This is event tracking only; Pulse does not sync with
  payment providers.
- **AI generation**: model, provider, prompt and completion tokens,
  latency and cost. Prompt and response text are not sent unless you
  add them yourself.
- **Flag evaluation**: reads the running experiments for the website,
  assigns a variant by a deterministic weighted hash of website, key and
  visitor, and records one `experiment-exposure` event per result. The
  same visitor keeps the same variant across calls and processes.

Calls are queued in memory and sent in batches of up to 100. Call
`flush()` before a short-lived process exits, or `shutdown()` to flush
and stop the timer. Flush reports sent and dropped counts instead of
throwing, so a Pulse outage does not break your app.

## Privacy

No SDK reads, sets, or sends cookies. The session cache token the
server returns is kept in memory only. When a visitor opts out, queued
calls are dropped and nothing is sent, including flag lookups. The
React Native SDK can persist the opt-out choice through a storage
adapter you pass in; nothing else is stored on the device.

## Example

```js
import { Pulse } from "@pulselytics/node";

const pulse = new Pulse({
  websiteId: "your-website-id",
  baseUrl: "https://pulse.example.com",
});

pulse.pageview({ url: "https://shop.example.com/pricing", title: "Pricing" });
pulse.track("signup", { plan: "pro" });
pulse.identify("user-123", { plan: "pro" });
pulse.revenue(49, { currency: "USD" });

const variant = await pulse.evaluateFlag("checkout", { distinctId: "user-123" });

await pulse.shutdown();
```

Per-language examples are in each folder README under `sdks/`.
