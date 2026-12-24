<p align="center">
  <img src="apps/web/src/app/icon.svg" alt="Pulse logo" width="90">
</p>

<h1 align="center">Pulse</h1>

<p align="center">
  Analytics for websites, apps and products, running on your own
  server. A script tag or an SDK records pageviews, screens and custom
  events. The dashboard shows visitors, pages, sources, countries and
  devices, alongside links, pixels, boards, uptime, errors and session
  replays. The tracker sets no cookies and no IP address is stored.
  There is no hosted Pulse service: you run it, and the data stays in
  your database.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@pulselytics/api-client"><img src="https://img.shields.io/npm/v/@pulselytics/api-client" alt="@pulselytics/api-client on npm"></a>
  <a href="https://www.npmjs.com/package/@pulselytics/mcp"><img src="https://img.shields.io/npm/v/@pulselytics/mcp" alt="@pulselytics/mcp on npm"></a>
  <img src="https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg" alt="Node.js 20 or newer">
</p>

![Pulse walkthrough](docs/pulse-walkthrough.gif)

---

## Features

### Core analytics

**Website overview** - headline stats, a traffic chart with dated annotation
markers, and breakdowns for pages, sources, location and environment. Filters are set in a filter builder
that is present on the traffic screens. Clicking a breakdown row adds
that row as a filter. The overview also shows a note comparing the last
24 hours with the week before.

![Website overview](docs/screenshots/overview.png)

- Pageviews, sessions, events and custom event data, in real time
- Goals and funnels with editors, journeys, retention and monthly cohorts.
  Identified users count once in retention across sessions and devices,
  and a visit ends after 30 minutes without activity
- Revenue tracking, with a value per goal conversion next to tracked revenue
- Campaign (UTM) panels, first and last click attribution, and a campaign
  link builder that saves tagged links and shows the visits they brought in
- Segments and cohorts, applied from the filter builder
- Compare a period against the previous one or the same period last year,
  or compare two websites in one view

### Realtime and sessions

**Realtime** - the last 30 minutes, refreshed every 10 seconds, with page,
referrer, country, browser, device and event breakdowns and a searchable
activity log.

![Realtime](docs/screenshots/realtime.png)

**Sessions** - a visitor table, a weekday and hour heat grid, and a visitor
profile with the full activity timeline.

![Sessions](docs/screenshots/sessions.png)

- Session replays with a player, saved replays, sample rate and text
  masking per website. Field values are never recorded.
- Click and scroll heatmaps per page, split by desktop, tablet and mobile
- Error tracking grouped by failure, with resolve and ignore states. A
  resolved issue reopens if it happens again.

### Engagement and performance

**Performance** - Core Web Vitals from recorded visits. Pages are listed
in order of LCP, slowest first.

![Performance](docs/screenshots/performance.png)

- Time on page from visible time only, scroll depth per page, outbound
  link clicks, file downloads and form submissions, each switchable off
  on the script tag
- Form field names and values are never read or stored, only the form name,
  action path, method and field count
- A broken pages report for not-found pages visitors reached, and a search
  keywords report built from referrer data. It shows the share of visits
  where the search engine sent no keyword
- A/B experiments with weighted variants and conversion counts per variant
- Bot traffic checked by user agent, headers, browser signals, network
  and request rate, stored apart from visitor data with a blocked-traffic
  report and exclusion lists for addresses, networks, paths and origins
- Tracker controls for button clicks, form interactions, copied text and
  input changes without reading field values, plus skip and mask path
  patterns, hash routes, namespaces and a visitor opt-out

### Dashboards, boards and sharing

**Custom dashboards** - widgets for metrics, charts, goals, funnels, revenue
and campaigns, arranged in rows with resize controls.

![Custom dashboards](docs/screenshots/dashboards.png)

- Boards and a personal dashboard from the same widget system
- A roll-up across every website you can access
- Public share links for websites, boards, links and pixels. Read-only, with
  optional expiry and password. Deleting a link revokes access. Shares can
  be embedded in another page with a copy-paste snippet.
- Tracked links and tracking pixels, each with their own analytics screen
- Teams with owner, manager, member and view-only roles, email invitations
  for team members and single-site guests, and pinned sites in the list

### Monitoring and operator tools

**Uptime** - one monitor per website, with incidents, down time on the
overview, and an optional public status page.

![Uptime](docs/screenshots/uptime.png)

- Alert rules for traffic spikes, drops and silence, delivered by webhook,
  Slack, Discord, Telegram or email, with a cooldown period between
  messages for the same rule
- Daily and weekly digests, and a monthly PDF report by email
- Ask Pulse: questions in plain language about totals, rankings, bounce
  rate and revenue. Each answer shows the query plan that produced it
- A live event debugger, deploy annotations from your deploy step, and
  event webhooks with a delivery log
- CSV import with a preview step before rows are written. Rows already
  imported are recognised and skipped. Google Analytics 4 history can be
  imported through your own Google OAuth client, and Search Console and
  Google Ads reports sit next to the traffic they explain
- Warehouse export to a server folder, an S3 compatible bucket or a
  BigQuery table, run manually or on a schedule

### More tools

The More tools screen groups the rest of the site toolkit in one place.

- Feature flags with percentage rollout, variants, targeting, remote
  config, server-side evaluation and exposure counts
- Groups for companies and teams, member assignment, profile counters
  and heavy-user lists
- A report builder with up to 26 series, formula series, histograms,
  flow charts, per-tile date ranges, chart and table views, and a
  read-only SQL explorer with row and time caps
- Importers for Mixpanel, Amplitude, Simple Analytics and Fathom files,
  plus a bulk event import with history and retry
- Notification rules that fire on an event or a completed funnel, with
  message templates, web push, a history feed and webhook transforms.
  Web push needs a VAPID key pair in the server environment (see
  `.env.example`) and notification permission granted in each browser
  that should receive it
- Channel classification across 29 channels including AI referrals, ad
  click-ID source recovery, and network breakdowns by provider and
  connection type when the host supplies them
- AI observability for LLM generations: tokens, cost, latency and
  errors tied to the visitor and session
- A proof-of-work CAPTCHA with a validation API and challenge analytics
- A live visitor widget embed, wallboard mode, site transfer between
  organisations, organisation API keys with scoped permissions, an API
  usage page, rage-click markers, replay mask and block selectors,
  error affected-visitor counts, load timing phases, timezone and hour
  format settings, a command palette and drag-to-zoom charts
- SDKs in the `sdks` folder for Node, Python, Ruby, Rust, Java, Swift,
  Kotlin, React Native and Flutter, with Next.js, Nuxt, Astro, Remix and
  Express wrappers. See [docs/sdks.md](docs/sdks.md).

### Privacy and admin

- No cookies, no stored IP addresses. Visitors are recognised by a salted
  hash that rotates monthly by default.
- Visitor lookup and erasure, a retention period with automatic deletion
  of old raw events, and an audit log of exports, imports and cleanup
- Two-factor sign-in with an authenticator app and one-time backup codes.
  Admins can require it for a user, a team or everyone.
- Personal API keys, shown once at creation and stored hashed, with
  read-only or read and write scope. The default scope is read-only.
- An admin area for users, websites and teams, outgoing mail settings and
  the background scheduler
- Single sign-on through a signed token, Google, OIDC or SAML, matched to
  existing accounts. Shields drop your own traffic by IP, hostname, country
  or page before it is stored. Installation checks confirm the snippet is
  live, and a Google Tag Manager tag is generated for tag-manager installs
- An OpenAPI spec at /api/openapi with a browsable explorer at /api-docs,
  keyboard shortcuts (press ?), and interface language choices for the
  shell in English, Hindi, Spanish, French, German, Portuguese and Japanese

## Tracking a site

Add the snippet from the add website dialog to the head of your site.
Traffic is counted by website id, whatever hostname the page runs on, so
testing from localhost shows in the reports. Local traffic is not flagged
as bot traffic.

```html
<script defer src="https://your-pulse-host/script.js" data-website-id="YOUR-WEBSITE-ID"></script>
```

Send a custom event from your own code:

```js
window.pulse.track("signup", { plan: "starter" });
window.pulse.identify("user-123", { plan: "starter" });
```

Uncaught errors are reported automatically. Optional add-on scripts cover
session recording (`recorder.js`), experiments (`pulse-ab.js`) and web
vitals (`pulse-vitals.js`). Each is documented on its screen in the app.

## Getting started

### Requirements

- Node.js 20 or newer
- A PostgreSQL database

### Install from source

```bash
git clone https://github.com/Abhisheklang/pulse-analytics.git
cd pulse-analytics
npm install
cp .env.example apps/web/.env
```

Edit `apps/web/.env`: point `DATABASE_URL` at your database and set
`APP_SECRET` to a long random value. The app refuses to sign login tokens
in production without one.

Create the tables and load the demo data:

```bash
npm run db:migrate -- --name init
npm run seed
```

### Run it

```bash
npm run dev
```

The server listens on `PORT` from `apps/web/.env`, or 3000 when it is not
set. The seed prints a generated password for each seeded account once,
in the seed output. Open http://localhost:3000 and sign in as `demo` or
`admin` with the printed password. Every seeded account asks for a new
password on first sign-in.

For a production-style run:

```bash
npm run build
npm run start
```

Run it behind a reverse proxy for production use. If the proxy sets
forwarded address and location headers, set `TRUSTED_PROXIES=true` so
visitor identity and country use them. Leave it off when callers can reach
Pulse directly, since those headers can be spoofed.

### Run with Docker

Docker Compose starts Pulse and PostgreSQL together. Set `APP_SECRET`
to a long random value first:

```bash
git clone https://github.com/Abhisheklang/pulse-analytics.git
cd pulse-analytics
APP_SECRET=$(openssl rand -hex 32) docker compose up --build
```

The app container applies database migrations on start and listens on
http://localhost:3000. Set `PORT` to use a different host port. To load
the demo data and the first accounts on first start, add `PULSE_SEED=1`
to the app environment in `docker-compose.yml`. The seed prints a
generated password for each seeded account once, in the container log,
and does nothing once accounts exist. You can also run it later with
`docker compose exec app node apps/web/prisma/seed.js`.

Then sign in as `demo` or `admin` with the printed password. Every
seeded account asks for a new password on first sign-in. A prebuilt image is also published at
`ghcr.io/abhisheklang/pulse-analytics:latest`.

## npm packages

| Package | Version | What it does |
| --- | --- | --- |
| [@pulselytics/api-client](https://www.npmjs.com/package/@pulselytics/api-client) | 1.2.5 | Typed client for the Pulse API |
| [@pulselytics/mcp](https://www.npmjs.com/package/@pulselytics/mcp) | 1.2.5 | MCP server package, read-only |

```bash
npm install @pulselytics/api-client
```

To use the MCP server from a client, point it at the package and set
your Pulse address and API key:

```json
{
  "mcpServers": {
    "pulse": {
      "command": "npx",
      "args": ["-y", "@pulselytics/mcp"],
      "env": {
        "PULSE_URL": "https://analytics.example.com",
        "PULSE_API_KEY": "your-api-key"
      }
    }
  }
}
```

The app can also serve the MCP tools over HTTP at `/mcp`. Set
`MCP_ENABLED=1` in the server environment and send a personal API key.

## How it is put together

- `apps/web` is the deployable app: pages, API routes, the tracker script
  and the database schema.
- `packages/ui` holds the design tokens and shared components, including
  the custom dropdown and date range pickers.
- `packages/api-client` is the typed API client published on npm.
- `packages/mcp` defines the read-only question tools published on npm.

PostgreSQL stores accounts, websites, visitor sessions and events.
Aggregation for stats, charts and breakdowns runs in SQL. The same
filter and date range logic is used on each screen. A scheduler inside the server
runs alert checks, digests, uptime probes and retention cleanup.

## FAQ

**Does Pulse use cookies?**
No. The tracker sets no cookies and no IP address is stored. Visitors are
recognised by a salted hash that rotates monthly by default.

**How is Pulse different from Google Analytics?**
Pulse runs on your server and stores analytics in your database. The data
is not sent to an ad platform, and the tracker sets no cookies.

**Can I bring old data in?**
Yes. The CSV importer previews rows before writing, skips bad rows with a
reason, and recognises rows it has already imported.

**What do I need to run it?**
Node.js 20 or newer and PostgreSQL. External calls go only to the
delivery endpoints configured in the app.

## License

MIT. See [LICENSE](LICENSE).

---

## Native companion apps (macOS & Android)

Native, open-source desktop and mobile clients live in [`clients/`](clients/):

- **macOS (`clients/macos/`)** — Pure Swift / SwiftUI Universal 2 app (`arm64` Apple Silicon + `x86_64` Intel, macOS 14+) with menu-bar live visitor counter, Swift Charts traffic graphs, realtime & event views, embedded web dashboard, and macOS Keychain storage. Build with `./clients/macos/build-universal.sh`.
- **Android / Pixel (`clients/android/`)** — Kotlin + Jetpack Compose Material 3 app (Material You dynamic color, custom Canvas traffic chart, realtime & event tabs, embedded web view, and Android Keystore `AES/GCM` encrypted token storage). Build with `cd clients/android && ./gradlew assembleDebug`.

Prebuilt Universal macOS `.app.zip` and Android `.apk` binaries are attached on the [Releases](https://github.com/cannitellinicholas-spec/pulse-analytics/releases) page.
