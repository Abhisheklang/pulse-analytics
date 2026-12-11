<p align="center">
  <img src="apps/web/src/app/icon.svg" alt="Pulse logo" width="90">
</p>

<h1 align="center">Pulse</h1>

<p align="center">
  Web analytics you run on your own server. Add one small script to a site and
  Pulse records pageviews and custom events, then shows visitors, pages,
  sources, countries and devices in a clean dashboard. The tracker sets no
  cookies and no IP address is stored.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@pulselytics/api-client"><img src="https://img.shields.io/npm/v/@pulselytics/api-client" alt="@pulselytics/api-client on npm"></a>
  <a href="https://www.npmjs.com/package/@pulselytics/mcp"><img src="https://img.shields.io/npm/v/@pulselytics/mcp" alt="@pulselytics/mcp on npm"></a>
  <img src="https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg" alt="Node.js 20 or newer">
</p>

<p align="center">
  <a href="docs/pulse-walkthrough.mp4">Watch a short walkthrough of the running app</a>
</p>

---

## Features

### Core analytics

**Website overview** - headline stats, a traffic chart with dated annotation
markers, and breakdowns for pages, sources, location and environment. One
filter builder works on every traffic screen, and clicking a breakdown row
adds it as a filter. A one-line note appears when the last 24 hours look
unusual against the week before.

![Website overview](docs/screenshots/overview.png)

- Pageviews, sessions, events and custom event data, in real time
- Goals and funnels with editors, journeys, retention and monthly cohorts
- Revenue tracking, with a value per goal conversion next to tracked revenue
- Campaign (UTM) panels, first and last click attribution, and a campaign
  link builder that saves tagged links and shows the visits they brought in
- Segments and cohorts you can apply from the filter builder anywhere
- Compare a period against the previous one or the same period last year,
  or put two of your websites side by side

### Realtime and sessions

**Realtime** - the last 30 minutes, refreshed as visitors arrive, with page,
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

**Performance** - Core Web Vitals from real visits, with the slowest pages
ranked by LCP so you know where to look first.

![Performance](docs/screenshots/performance.png)

- Scroll depth per page, outbound link clicks, file downloads and form
  submissions, each switchable off on the script tag
- Form field names and values are never read or stored, only the form name,
  action path, method and field count
- A broken pages report for not-found pages visitors reached, and a search
  keywords report built from referrer data, honest about how much the
  search engines strip out
- A/B experiments with weighted variants and a conversion verdict
- Bot traffic flagged by user agent, with a filter toggle on the data
  quality screen

### Dashboards, boards and sharing

**Custom dashboards** - widgets for metrics, charts, goals, funnels, revenue
and campaigns, arranged in rows you can resize.

![Custom dashboards](docs/screenshots/dashboards.png)

- Boards and a personal dashboard from the same widget system
- A roll-up across every website you can access
- Public share links for websites, boards, links and pixels. Read-only, with
  optional expiry, and deleting a link stops access straight away.
- Tracked links and tracking pixels, each with their own analytics screen
- Teams with owner, manager, member and view-only roles

### Monitoring and operator tools

**Uptime** - one monitor per website, with incidents, down time on the
overview, and an optional public status page.

![Uptime](docs/screenshots/uptime.png)

- Alert rules for traffic spikes, drops and silence, delivered by webhook,
  Slack, Discord, Telegram or email, with a cooldown so one long spike
  sends one message
- Daily and weekly digests, and a monthly PDF report by email
- Ask Pulse: plain-language questions about totals, rankings, bounce rate
  and revenue, answered with the plan that ran shown under each answer
- A live event debugger, deploy annotations from your deploy step, and
  event webhooks with a delivery log
- CSV import with a preview before anything is written, and importing the
  same file twice does not double the numbers
- Warehouse export to a server folder, an S3 compatible bucket or a
  BigQuery table, on a schedule if you want

### Privacy and admin

- No cookies, no stored IP addresses. Visitors are recognised by a salted
  hash that rotates monthly by default.
- Visitor lookup and erasure, a retention period with automatic deletion
  of old raw events, and an audit log of exports, imports and cleanup
- Two-factor sign-in with an authenticator app and one-time backup codes.
  Admins can require it for a user, a team or everyone.
- Personal API keys, shown once and stored hashed, with read-only or read
  and write scope. New keys are read-only unless you choose otherwise.
- An admin area for users, websites and teams, outgoing mail settings and
  the background scheduler
- Optional single sign-on through a signed token from your identity
  provider

## Tracking a site

Add the snippet from the add website dialog to the head of your site:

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

Open http://localhost:3000 and sign in as `demo` with password
`demo-password` to see the seeded sites, team, links, pixels and boards.
The seed also creates an `admin` account with password `change-me-now`,
which asks for a new password on first sign-in. Change both before putting
Pulse anywhere real.

For a production-style run:

```bash
npm run build
npm run start
```

Run it behind a reverse proxy for production use. If the proxy sets
forwarded address and location headers, set `TRUSTED_PROXIES=true` so
visitor identity and country use them. Leave it off when callers can reach
Pulse directly, since those headers can be spoofed.

## npm packages

| Package | Version | What it does |
| --- | --- | --- |
| [@pulselytics/api-client](https://www.npmjs.com/package/@pulselytics/api-client) | 0.83.0 | Typed client for the Pulse API |
| [@pulselytics/mcp](https://www.npmjs.com/package/@pulselytics/mcp) | 0.3.0 | Read-only tools for asking questions about your data |

```bash
npm install @pulselytics/api-client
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
Aggregation for stats, charts and breakdowns runs in SQL, so filters and
date ranges stay consistent across screens. A scheduler inside the server
runs alert checks, digests, uptime probes and retention cleanup.

## Limits, plainly

- Search Console and Google Ads are not connected. Those screens say so
  instead of showing invented numbers.
- The country map is a tile grid, one tile per country shaded by
  pageviews, not a geographic outline.
- The interface text is English. The language choice in preferences is
  saved on the device but does not translate the screens yet.
- There is no hosted version and no Docker image. You run it from source
  on your own server.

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
Node.js 20 or newer and PostgreSQL. Nothing else phones home: the only
external calls are the delivery endpoints you configure yourself.

## License

MIT. See [LICENSE](LICENSE).
