# Pulse

Pulse is a privacy-first web analytics app. Add one small script to a site and
Pulse records pageviews and custom events, then shows visitors, pages, sources,
countries and devices in a clean dashboard. No cookies are set for visitors and
no IP address is stored.

![Pulse overview](docs/screenshots/overview.png)

A short walkthrough of the running app is at
[docs/pulse-walkthrough.mp4](docs/pulse-walkthrough.mp4).

![Realtime](docs/screenshots/realtime.png)

![Sessions](docs/screenshots/sessions.png)

![Performance](docs/screenshots/performance.png)

![Custom dashboards](docs/screenshots/dashboards.png)

![Uptime](docs/screenshots/uptime.png)

## What is in this build

- Sign in with a username and password, with a forced password change for the
  first admin account.
- A websites list with search, sorting, card and table views, and an add
  website flow that shows the tracking snippet.
- A website overview with headline stats, a traffic chart, and breakdowns for
  pages, sources, location and environment, plus a custom date range picker.
  The location panel includes a tile-grid country map, one tile per country,
  shaded by pageviews, with zoom controls. The same map appears on the
  realtime screen and as a board widget.
- A search keywords report built from referrer data Pulse already collects:
  search visits, the keywords engines actually sent, the share counted as
  not provided, and the landing pages. Most large engines strip the typed
  words, so the screen states that limit and shows how much is missing.
  Search Console is not connected in this install, so there are no
  impressions or positions, and the Ads screen says the same for Google Ads.
- An engagement screen for scroll depth per page (average, median and reach
  at 25, 50, 75, 90 and 100 percent), outbound link clicks, file downloads
  and form submissions. The tracker sends these by default, each part can
  be switched off on the script tag, and form field names and values are
  never sent or stored, only the form name, action path, method and field
  count.
- A realtime view covering the last 30 minutes, refreshed every 10 seconds,
  with page, referrer, country, browser, device and event breakdowns and a
  searchable activity log.
- An events screen with per-event totals, a property explorer (value, numeric,
  date and list properties, plus a pivot table) and an activity tab.
- A sessions screen with a visitor table, a weekday and hour heat grid,
  session property exploration, and a visitor profile with the full activity
  timeline and property payloads.
- A compare screen that puts the selected period against the previous period
  or the same period last year, per metric and per breakdown.
- Segments and cohorts: saved filter sets and action-based audiences that can
  be applied from the filter builder on every traffic screen, plus a monthly
  cohorts screen grouping visitors by first-visit month with return rates
  for each later month. Anonymous identity rotates monthly, so anonymous
  returners can count as new in a later month and later-month return is a
  floor; the screen shows the identified share that can be followed across
  months.
- One filter builder everywhere: field filters with operators, event and
  session property filters, match all or any, and saved segments or cohorts.
  Range and filters live in the URL, and clicking a breakdown row on the
  overview adds it as a filter.
- A one-line note on the overview when the last 24 hours look unusual
  against the week before, naming the referrer behind the move when one
  referrer explains most of it.
- Reports for each website: saved goals and funnels with editors, journeys,
  retention cohorts, first and last click attribution, campaign (UTM) panels
  with share charts, revenue with currency selection and purchaser sessions,
  page performance percentiles, and a multi-field breakdown table. A goal can
  carry a value per conversion, shown as goal value and value per visitor
  next to the tracked revenue from converting visitors. Dated annotations can
  be added from the overview and appear as markers on the traffic chart.
- Teams with owner, manager, member and view-only roles. Websites, links,
  pixels and boards can belong to a person or a team, members join with an
  access code, and view-only members can look without changing anything.
- Tracked links at `/q/<slug>` that count each click and then redirect, and
  tracking pixels at `/p/<slug>` that count each load. Both have their own
  analytics screens with sources, environment and location breakdowns.
- Public share links for websites, boards, links and pixels. A share link is
  read-only, can allow or fix the date range and filters, can pin a theme,
  and can carry an expiry date. Deleting a link, or its expiry passing, stops
  access straight away, including for anyone already viewing it.
- Boards and a personal dashboard built from the same widget system: rows of
  resizable columns, a widget picker with a live preview, and widgets for
  metrics, charts, goals, funnels, revenue, campaigns and notes.
- Session replays with a player (play, scrub, speed, step list), saved
  replays, and recording settings per website: sample rate and text masking.
  Field values are never recorded, and masked text stays masked on the server.
- Click and scroll heatmaps per page, split by desktop, tablet and mobile
  widths, collected by the recorder script.
- Error tracking: the tracker reports uncaught errors, grouped by failure,
  with occurrence charts, breakdowns by browser, page and release, recent
  occurrences linked to visitor profiles, and resolve or ignore states. A
  resolved issue reopens if it happens again.
- Data export as CSV or JSON for people who can edit the website, with every
  export written to an audit log.
- Warehouse export jobs that deliver NDJSON or CSV event files, revenue
  included, straight to their destination: the server export folder, an S3 or
  S3-compatible bucket, or a BigQuery table. Jobs pick a lookback and can run
  on a schedule through the exports cron endpoint. Credentials are stored on
  the job and shown masked, and local files can be downloaded from the run
  history by people who can edit the website.
- A CSV importer with presets for Pulse exports, spreadsheets and server log
  summaries. Preview rows first to see valid, skipped and already-present
  counts with a sample, without writing anything. Bad rows are skipped with
  a reason, importing the same file twice does not double the numbers, and
  the same rows in a different order are recognised as already present.
  Identical event content in a later separate file is also treated as
  already present.
- Privacy and retention tools: a retention period with automatic deletion
  of raw events older than the cutoff, which can be switched off, plus
  on-demand cleanup, a stored-fields summary, visitor lookup and erasure,
  and an audit log of exports, imports, cleanup and erasure. Cleanup also
  removes old replay chunks, heatmap points, error events and sessions left
  with no events. Reports then cover only what remains.
- Pulse tools for each website: plain-language insights, an Ask Pulse box
  that answers supported questions about totals, rankings, bounce rate and
  revenue with the plan it ran, alert rules, scheduled digests and monthly
  PDF reports, a live event debugger, experiments, revenue tracking, uptime
  monitoring with down time on the overview, web vitals with the slowest
  pages ranked by LCP, a broken pages report, data quality checks with a
  bot traffic filter toggle, and a visitors badge, an opt-in public status
  page, event webhooks and deploy annotations.
- A campaign link builder that tags a destination address with UTM source,
  medium, campaign, term and content, saves the link, and shows the visits
  it brought in, matched by source, medium and campaign.
- A compare websites screen that puts two of your websites side by side for
  the same period: visitors, pageviews, visits, bounce rate, the change
  against the period before, daily pageviews, top pages and top referrers.
- A roll-up across every website you can access, custom dashboards built
  from widgets over your sites, and a getting started checklist that ticks
  itself off as setup is detected.
- A background scheduler inside the server for alert checks, digests,
  uptime probes and retention cleanup, with outgoing mail settings and an
  audit log for admins under Operations.
- Account settings for every user: preferences stored in the browser
  (default date range, timezone, time format, language preference, theme
  and accent colour), a profile summary, password change, and website and
  team management screens. The language choice is saved on the device; the
  interface text itself is English in this build, on share pages too.
- Two-factor sign-in with an authenticator app. The secret is encrypted on
  the server, backup codes work once each, accepted codes cannot be
  replayed, and repeated wrong codes lock the challenge for a while.
  Admins can require it for one user, one team or everyone. A user who
  must enrol but has not gets a restricted session that only completes
  setup, and admins can reset a lost enrolment.
- Personal API keys for scripts, shown once when created and stored
  hashed. Send a key as a bearer token or in the `x-pulse-api-key` header.
  Each key has a scope. New keys are read-only unless you choose otherwise:
  a read-only key can read analytics and ask Pulse questions, but cannot
  change data, export files, or open privacy, import, webhook, share,
  alert, report schedule or status page settings. A read and write key acts
  with the data rights of its owner. Keys that existed before scopes keep
  write access until narrowed on the API keys screen. Neither scope can
  change passwords, manage keys, touch two-factor settings or open admin
  areas, and a key cannot widen its own scope.
- An admin area for users, websites and teams across the install, the
  two-factor policy screens, the audit log with an action filter, the
  scheduler and outgoing mail settings. The last admin account cannot be
  demoted or deleted.
- Website settings in one place: details, tracking and recorder snippets,
  recording and masking choices, share links, ownership transfer, and
  reset or delete behind type-to-confirm. A test console sends sample
  pageviews, events and revenue through the real collection endpoint.
- Optional single sign-on. Set `SSO_SECRET` and have your identity
  provider sign a short-lived token naming the Pulse username; the `/sso`
  page exchanges it for a session. Without the secret, sign-in is username
  and password only. Accounts with two-factor sign-in still enter a code
  after single sign-on.
- A tracker script served at `/script.js` that sends pageviews and events to
  `POST /api/send`.
- A deterministic seed with demo sites and traffic, so every screen has real
  numbers to look at.

## Running it locally

You need Node 20 or newer and a PostgreSQL database.

1. Create the database and a user for it:

   ```sql
   CREATE ROLE pulse_rebuild LOGIN PASSWORD 'pulse_rebuild_local';
   CREATE DATABASE pulse_rebuild OWNER pulse_rebuild;
   ```

2. Copy the example environment file and adjust it if your database details
   differ:

   ```bash
   cp .env.example apps/web/.env
   ```

   `DATABASE_URL` points at your database. `APP_SECRET` signs login tokens, so
   set it to a long random value before deploying anywhere real. The app
   refuses to sign tokens in production without one. If Pulse sits behind
   a proxy you control that sets forwarded address and location headers,
   set `TRUSTED_PROXIES=true` so visitor identity and country use them;
   leave it off when callers can reach Pulse directly, since those headers
   can be spoofed.

3. Install dependencies from the repository root:

   ```bash
   npm install
   ```

4. Create the tables and load the demo data:

   ```bash
   npm run db:migrate -- --name init
   npm run seed
   ```

5. Start the app:

   ```bash
   npm run dev
   ```

   Open http://localhost:3000 and sign in as `demo` with password
   `demo-password` to see the seeded sites, team, links, pixels and boards.
   The seed also creates `maya` (team manager), `arjun` (team member) and
   `sara` (team view-only), each with the password `<name>-password`, so the
   team roles can be tried from each side, plus a `viewer` account with
   password `viewer-password` for read-only access. Maya has two-factor
   sign-in on with a known demo secret, so the code step can be tried with
   any authenticator app. The `admin` account uses password
   `change-me-now` and asks for a new password on first sign-in.

For a production-style run:

```bash
npm run build
npm run start
```

## Tracking a site

Add the snippet from the add website dialog to the head of your site:

```html
<script defer src="https://your-pulse-host/script.js" data-website-id="YOUR-WEBSITE-ID"></script>
```

Send a custom event from your own code:

```js
window.pulse.track("signup", { plan: "starter" });
window.pulse.identify("user-123", { plan: "starter" });
window.pulse.captureError(new Error("Checkout failed"));
window.pulse.notFound();
```

Call `window.pulse.notFound()` once on your not-found page. The tracker
cannot read the HTTP status of the page it runs on, so this is how a visit
is recorded as a confirmed 404 for the broken pages report. Pages that
look like a 404 by path or title are listed there too, marked as matched
rather than confirmed.

Uncaught errors and rejected promises are reported automatically. Add
`data-error-tracking="false"` to the tracker script tag to switch that off.

The tracker also reports engagement: the furthest scroll depth on each page,
outbound link clicks, file downloads and form submissions. Outbound and
download destinations keep the domain and path only; query strings are
dropped. A form submission records the form name (from `data-pulse-form`,
then the form id or name), the action path, the method and the field count.
Field names and field values are never read. Switch each part off on the
script tag with `data-scroll-depth="false"`, `data-outbound-links="false"`,
`data-downloads="false"` or `data-forms="false"`. A click is not proof the
destination loaded or the file arrived, and a form count is a submit event
in the browser, not proof the server accepted it.

## Recording replays and heatmaps

Switch recording on under Replays for the website, then add the recorder
script after the tracker:

```html
<script defer src="https://your-pulse-host/recorder.js" data-website-id="YOUR-WEBSITE-ID"></script>
```

The recorder samples visitors at the rate set for the website, records clicks,
scroll depth and page snapshots, and never sends field values. Mark anything
sensitive with `data-pulse-mask` and its text is hidden in replays. Strict
masking hides all recorded text.

## Alerts, digests and delivery channels

Alert rules watch pageviews or visitors over a trailing window and compare
it with the window before. After a rule fires it stays quiet for its
cooldown, a day by default, so one long spike sends one message instead of
one per check. Held checks are logged as held, with the time the rule can
send again.

Digests send a daily or weekly summary for a website. A weekly digest goes
out on the weekday and hour you pick, in the timezone you pick, and carries
visitors, pageviews, top pages, goals with their value, revenue and the
anomaly note, with a CSV of the tables attached to email. The reports screen
shows the next send time and a preview of the exact text before anything is
sent. Both alerts and digests can deliver by webhook, Slack, Discord,
Telegram or email, and every check and send is logged with its delivery
result, fired or not.

A monthly report sends on the day of the month and hour you pick, in the
timezone you pick; short months send on their last day. It covers the last
30 days and is delivered by email with a PDF attached, branded with the
site name and carrying traffic, top pages, top referrers, top countries,
goals and revenue. The PDF can also be downloaded from the reports screen
by people who can edit the website. The PDF uses a standard font, so
characters outside Latin-1 are shown as question marks in it.

Email needs an SMTP server, set under Operations by an admin. Slack and
Discord need an incoming webhook address from those services. Telegram
needs a bot token and a chat id. Webhook deliveries can be signed with a
secret; receivers get an `x-pulse-signature` header to verify.

Delivery and uptime probe addresses are checked before use: addresses
inside your own network are refused, so a rule cannot be pointed at
internal services. For local testing against a sink on your own machine,
start the server with `PULSE_ALLOW_LOCAL_SINKS=true`. Leave it off anywhere
real.

## Uptime, broken pages, slow pages and bot traffic

Each website can have one uptime monitor. It probes the address you give
on its interval, opens an incident when the site stops answering, and can
notify a webhook. The overview shows whether the site is up and how long
it was down in the last 24 hours and 30 days, and the uptime screen shows
each incident with its duration. Probe addresses inside your own network
are refused, including after redirects, unless local sinks are allowed
for testing as described above.

The broken pages report lists not-found pages visitors reached, ranked by
views, with where they came from, their share of pageviews, and when they
were first and last seen. The web vitals screen ranks the slowest pages
by LCP p75, with a minimum samples setting so one slow visit does not top
the list.

Visits from known bot and crawler user agents are recorded and flagged.
The bot filter on the data quality screen is on by default and keeps them
out of reports; turning it off counts them, including bot visits already
recorded. Detection is by user agent, so a bot that hides what it is will
not be flagged. Bot error reports are not recorded and bot visits are not
forwarded to the event webhook.

## Deploy annotations

Under Badge and webhooks, issue a deploy token and post to it from your
deploy step. Pulse adds a marker to the traffic chart:

```bash
curl -X POST https://your-pulse-host/api/pulse/websites/YOUR-WEBSITE-ID/deploy-annotation \
  -H "Authorization: Bearer <deploy-token>" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: <deploy-id>" \
  -d '{"note":"Deploy","version":"1.4.0"}'
```

The token is shown once when issued and stored hashed. Send it in the
header, never in the address. Retrying with the same idempotency key does
not add a second marker. Rotating or revoking the token stops the old one
straight away. An optional `date` can place the marker in the past, up to
a year back.

The scheduler runs inside the server process and uses a database lease so
two instances do not run the same job at once. The same jobs can be
triggered from outside through the cron endpoints; set `CRON_SECRET` in
the server environment and send it as the `x-cron-secret` header. Without
a secret, those endpoints only answer admin sessions, so set the secret
before deploying.

## Experiments and web vitals

Add the experiment script after the tracker to split visitors between
variants. It assigns each visitor a variant, sets it on the page as a
`data-pulse-ab-<key>` attribute, and reports the exposure. Conversion is
the event you pick, counted in the same session after exposure. A verdict
needs at least 30 exposures per variant.

```html
<script defer src="https://your-pulse-host/pulse-ab.js" data-website-id="YOUR-WEBSITE-ID"></script>
```

Add the vitals script after the tracker to collect LCP, INP, CLS, FCP and
TTFB from real visits. The Web vitals screen shows the p75 reading per
page.

```html
<script defer src="https://your-pulse-host/pulse-vitals.js" data-website-id="YOUR-WEBSITE-ID"></script>
```

## Badge and status page

Under Badge, status and webhooks for a website you can switch on a visitors
badge. The badge address carries a token, so treat the full address as
private until you publish it. Rotating the token breaks old copies. The
older token status address still answers for copies already published.

The public status page is separate and off until you switch it on for that
website. Its address carries a random suffix, and anyone with the address
can see whether the site is up, 24 hour and 30 day uptime, down time and
incident times. Visitor numbers, the monitor address, response codes and
probe errors are not shown. Rotating the address or switching the page off
stops the old address straight away. The page is marked noindex and
no-store. The same screen forwards accepted pageviews and events to your
own endpoint as JSON, signed when a secret is set, with a delivery log.

## How it is put together

- `apps/web` is the deployable app: pages, API routes, the tracker script and
  the database schema.
- `packages/ui` holds the design tokens and shared components, including the
  custom dropdown and date range pickers. No browser popup controls are used.
- `packages/api-client` is a typed client for the API, covering 258
  operations.
- `packages/mcp` defines read-only tools for asking questions about the data.
  The app can also serve those tools over HTTP at `/mcp`: set
  `MCP_ENABLED=1` in the server environment and send a personal API key.
  Browser login tokens are not accepted there, and the route answers 404
  while it is switched off.

PostgreSQL stores accounts, websites, visitor sessions and events. Aggregation
for stats, charts and breakdowns runs in SQL, so filters and date ranges stay
consistent across screens.
