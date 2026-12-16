# Pulse Kotlin SDK

Kotlin on the JVM, JDK only, no dependencies. The artifact lives in
this repo under `sdks/kotlin` and is not published to Maven Central yet,
so include it as a local project or copy the two source files.

## Usage

```kotlin
import com.pulselytics.Pulse

val pulse = Pulse(
    Pulse.Config(
        websiteId = "your-website-id",
        baseUrl = "https://pulse.example.com",
        // apiKey = System.getenv("PULSE_API_KEY"), // optional
    )
)

pulse.screen("Pricing")
pulse.track("signup", mapOf("plan" to "pro"))
pulse.identify("user-123", mapOf("plan" to "pro"))
pulse.group("company", "acme", mapOf("seats" to 12))
pulse.revenue(49.0, currency = "USD")
pulse.aiGeneration(model = "model-name", promptTokens = 120, completionTokens = 40)

val variant = pulse.evaluateFlag("checkout", visitorId = "user-123")

pulse.shutdown() // flushes the queue
```

`screen` records a pageview with a screen path, so app screens land in
the same reports as web pages. On Android, call `flush()` from your
activity or application background callback.

## Configuration

| Option | Default | Notes |
| --- | --- | --- |
| `websiteId` | required | The website id from your Pulse dashboard. |
| `baseUrl` | `http://localhost:3000` | Your Pulse instance. Set this to its public address in production. |
| `apiKey` | none | Optional. Sent as `x-pulse-api-key` and a bearer token when set. Ingestion does not require it; set it only if your instance expects one. |
| `optOut` | `false` | Start opted out. `optOut()` and `optIn()` switch at runtime and drop anything queued. |
| `flushAt` | `20` | Queue size that triggers a send. |
| `flushInterval` | 5 seconds | Timer send. Set to zero to send only on `flush()`. |
| `timeout` | 5 seconds | Per request timeout. |
| `maxRetries` | `3` | Retries on network errors, timeouts, HTTP 429 and 5xx, with exponential backoff. |
| `recordExposure` | `true` | Record one `experiment-exposure` event per flag evaluation result. |

Option names follow each language's naming style, so `website_id` in
Python and Ruby, `websiteId` elsewhere.

## What each call sends

- Pageview: an `event` payload with the url, title, referrer and hostname.
- Event: an `event` payload with a name and a data object.
- Identify: an `identify` payload with the distinct id and properties.
  Later calls carry the same distinct id.
- Group: a `group-identify` event with `groupType` and `groupId`, and
  later events carry the same group fields in their data.
- Revenue: an event whose data holds `revenue` and `currency`, which the
  server records as a revenue row. This is event tracking only; there is
  no payment provider sync.
- AI generation: an `ai-generation` event with model, provider, token
  counts, latency and cost. Prompt and response text are not sent unless
  you put them in the data yourself.
- Flag evaluation: reads the running experiments for the website from
  `GET /api/pulse/experiments/config`, assigns a variant by a
  deterministic weighted hash of website, key and visitor, and records
  one exposure event. The same visitor keeps the same variant.

Calls are queued and sent in batches of up to 100 to `POST /api/batch`,
or one at a time to `POST /api/send`. `flush()` sends what is queued and
reports sent and dropped counts instead of throwing, so analytics
failures do not break the host app.

## Privacy

No cookies are read, set, or sent. The session cache token the server
returns is kept in memory only and is gone when the process ends. When
a visitor opts out, the queue is dropped and nothing is sent, including
flag lookups.
