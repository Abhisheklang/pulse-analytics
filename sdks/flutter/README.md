# Pulse Flutter SDK

The package lives in this repo under `sdks/flutter` and is not
published to pub.dev yet, so depend on it by path:

```yaml
dependencies:
  pulse_analytics:
    path: sdks/flutter
```

## Usage

```dart
import 'package:pulse_analytics/pulse_analytics.dart';

final pulse = Pulse(const PulseConfig(
  websiteId: 'your-website-id',
  baseUrl: 'https://pulse.example.com',
  // apiKey: '...', // optional
));

pulse.screen('Pricing');
pulse.track('signup', {'plan': 'pro'});
pulse.identify('user-123', {'plan': 'pro'});
pulse.group('company', 'acme', {'seats': 12});
pulse.revenue(49, currency: 'USD');
pulse.aiGeneration(model: 'model-name', promptTokens: 120, completionTokens: 40);

final variant = await pulse.evaluateFlag('checkout', distinctId: 'user-123');

await pulse.shutdown(); // flushes the queue
```

`screen` records a pageview with a screen path and skips repeats of the
current screen. Call `flush()` from your app lifecycle observer when
the app is paused.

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
