# Google connections and single sign-on

Pulse can connect a Google account per website for GA4 import, Search
Console reads and Google Ads campaign reporting. It can also sign
people in with Google or an OIDC identity provider. SAML configuration
and metadata are in place, with one named gap below. Everything here
is original code written against the public Google and OIDC API
documents. No schema change was needed: connections and SSO settings
live as JSON in the existing app_setting table, and OAuth tokens and
client secrets are encrypted at rest with AES-256-GCM under a key
derived from APP_SECRET, the same pattern two-factor secrets use.

## Google setup

1. In Google Cloud Console, create an OAuth client of type Web
   application. Enable the Google Analytics Data API, the Google
   Analytics Admin API, the Search Console API and the Google Ads API
   for the project.
2. Register these redirect addresses on the client, replacing the
   origin with your Pulse origin:
   - `<origin>/api/google/callback` for the per-website connection
   - `<origin>/api/auth/google/callback` for Google sign-in
3. Set the environment and restart Pulse:

```
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
# Optional, only when the request origin cannot be trusted:
APP_URL=https://pulse.example.com
GOOGLE_REDIRECT_URI=https://pulse.example.com/api/google/callback
GOOGLE_SIGNIN_REDIRECT_URI=https://pulse.example.com/api/auth/google/callback
```

Without GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET the import, Search
Console and Ads screens state that Google is not configured and name
these variables. Nothing pretends to be connected.

The connection asks for read-only scopes: analytics.readonly,
webmasters.readonly and adwords, plus openid, email and profile to
show which account connected. State, nonce and a PKCE verifier travel
in a signed httpOnly cookie, and the callback checks that the same
signed-in user who started the flow finishes it, with update access to
that website. Disconnect revokes the grant at Google on a best effort
basis and deletes the stored tokens.

## GA4 import

On a website import screen, connect Google, pick a GA4 property and a
date range, and import. Pulse reads daily rows by date, page, session
source and session medium from the Analytics Data API, with pageviews,
sessions and users, and writes them as Pulse sessions and pageview
events tagged imported-ga4, the same shape the CSV importer writes.

What aggregates cannot give back is stated in the panel: event times
inside a day are spread deterministically as placeholders, visitor
identity is not recreated, and session counts are recreated per row up
to per-import caps of 100,000 pageviews and 50,000 sessions. A run
that hits a cap says how much was left out in the import log, and a
shorter range imports the rest. Ids are deterministic, so re-running
the same range adds nothing twice. Each run is recorded in the
existing import log with source ga4. Remove GA4 import deletes exactly
the tagged events and the sessions the importer created; collected
data and CSV imports are untouched.

Universal Analytics cannot be imported. Google shut the UA reporting
APIs down, so there is no UA path in this code. Historical UA numbers
can still arrive through the CSV importer.

## Search Console

The searches screen gains a Search Console panel: top queries and
pages with clicks, impressions, click-through rate and average
position, plus totals, for the site chosen from the connected
account. The choice is stored on the connection. A site the connected
account cannot read is refused.

## Google Ads

The ads screen reads campaign impressions, clicks, CTR, average CPC,
cost and conversions from the Google Ads API over the same connection.
The Ads API also needs a developer token, which only exists on a
Google Ads manager account:

```
GOOGLE_ADS_DEVELOPER_TOKEN=...
# Optional, when querying client accounts under a manager account:
GOOGLE_ADS_LOGIN_CUSTOMER_ID=1234567890
# Optional API version override:
GOOGLE_ADS_API_VERSION=v19
```

Create the token in the manager account under Tools, API Center.
Google approves production access levels separately; a test token
only reads test accounts. Until the token is set, the ads screen
names this step. Costs arrive in micros and are shown in the account
currency units; Pulse does not convert currencies.

## Google sign-in

Off unless enabled:

```
PULSE_GOOGLE_SIGNIN=true
# Optional, restrict to one Google Workspace domain:
GOOGLE_SIGNIN_ALLOWED_DOMAIN=example.com
```

The login screen then offers Sign in with Google. Only identity
scopes are requested. The ID token signature, issuer, audience and
nonce are verified, the email must be verified by Google, and it must
match an existing Pulse username. No account is created and there is
no public signup. Accounts with two-factor sign-in still enter their
code, and accounts that must enrol get the restricted setup session,
exactly like password sign-in.

## OIDC single sign-on

Configure in the admin SSO screen at /admin/sso, or by environment
(environment wins):

```
OIDC_ISSUER=https://idp.example.com
OIDC_CLIENT_ID=...
OIDC_CLIENT_SECRET=...
OIDC_LABEL=Sign in with Example IdP
OIDC_ALLOWED_DOMAIN=example.com
OIDC_REDIRECT_URI=https://pulse.example.com/api/auth/oidc/callback
```

Register `<origin>/api/auth/oidc/callback` at the provider. Pulse
reads the discovery document, checks its issuer matches the configured
one, runs the authorization code flow with PKCE, state and nonce,
verifies the ID token against the provider keys with issuer, audience
and nonce checks, and falls back to userinfo for the email only when
the subject matches. The verified email must match an existing Pulse
username, with the same two-factor handling as Google sign-in.
Provider URLs pass the same outbound guard as other delivery
channels, so private addresses are refused unless the operator sets
PULSE_ALLOW_LOCAL_SINKS=true for local testing.

Stored settings keep the client secret encrypted and write-only: the
admin screen shows that a secret exists, never its value.

## SAML single sign-on

SAML settings can be stored in the admin SSO screen or set by
environment:

```
SAML_IDP_ENTITY_ID=...
SAML_IDP_SSO_URL=https://idp.example.com/sso/saml
SAML_IDP_CERTIFICATE=-----BEGIN CERTIFICATE-----...
SAML_SP_ENTITY_ID=https://pulse.example.com/api/auth/saml/metadata
SAML_LABEL=SAML single sign-on
```

The service provider metadata is served at
`<origin>/api/auth/saml/metadata` and advertises the assertion
consumer address `<origin>/api/auth/saml/acs`. Sign-in starts at
`/api/auth/saml/login`, which redirects to the identity provider with
an AuthnRequest. The assertion signature is verified with xml-crypto
against the configured certificate, only signed content is read, and
issuer, audience, validity window and recipient are checked. The
email NameID must match an existing Pulse account; sign-in never
creates accounts. The older shared-secret token exchange at
/api/auth/sso is unchanged.

## Security notes

- Tokens and secrets never reach the browser. API responses carry
  booleans such as hasClientSecret, never values.
- Connecting, importing, forgetting and disconnecting need a signed-in
  session with update access to the website. API keys cannot do them.
- Search Console and Ads reads refuse share links; they use the
  stored Google grant.
- Sign-in never creates accounts, whatever the provider returns.
- Rotating APP_SECRET invalidates stored tokens and secrets, the same
  as two-factor secrets. Reconnect Google and re-save SSO settings
  after a rotation.
