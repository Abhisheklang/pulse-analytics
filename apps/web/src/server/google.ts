import {
  createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual,
} from "crypto";
import { SignJWT, jwtVerify } from "jose";
import { prisma } from "./db";
import { ApiError, badRequest } from "./errors";
import { uuidFromString } from "./wave5";

// Google connections: GA4 import, Search Console reads and (in the auth
// routes) Google sign-in. Original code written against Google's public
// OAuth 2.0, Analytics Data/Admin and Search Console API documents.
//
// Environment:
//   GOOGLE_CLIENT_ID       OAuth client id from Google Cloud Console.
//   GOOGLE_CLIENT_SECRET   OAuth client secret. Server side only.
//   GOOGLE_REDIRECT_URI    Optional. Defaults to <origin>/api/google/callback.
//                          Register the exact value in Google Cloud Console.
//   APP_URL                Optional public origin used when a request origin
//                          cannot be trusted (behind a proxy, for example).
//   APP_SECRET             Existing Pulse secret. OAuth tokens are encrypted
//                          at rest with a key derived from it, the same
//                          pattern two-factor secrets already use.
//   PULSE_GOOGLE_SIGNIN    Set to "true" to offer Google sign-in on the
//                          login screen. Off unless set.
//   GOOGLE_SIGNIN_ALLOWED_DOMAIN  Optional. Restricts Google sign-in to one
//                          Google Workspace domain.
//   GOOGLE_ADS_DEVELOPER_TOKEN  Developer token from a Google Ads manager
//                          account. The Ads API refuses every call without
//                          one, so the Ads screen names it as a setup step
//                          until it is set. Needs Google approval for
//                          production access levels.
//   GOOGLE_ADS_LOGIN_CUSTOMER_ID  Optional manager account id (digits
//                          only) sent as login-customer-id when querying
//                          client accounts under a manager.
//   GOOGLE_ADS_API_VERSION  Optional. Defaults to v19.
//
// Without GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET every surface here
// reports a plain config-required state instead of pretending to work.
// Universal Analytics note: Google shut the UA reporting APIs down, so
// there is no UA import path. GA4 properties are the only import source;
// historical UA data has to arrive through the CSV importer.

export const GOOGLE_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/analytics.readonly",
  "https://www.googleapis.com/auth/webmasters.readonly",
  "https://www.googleapis.com/auth/adwords",
];

export const GA4_IMPORT_TAG = "imported-ga4";
export const GA4_SESSION_PREFIX = "ga4-import:";
export const MAX_IMPORT_EVENTS = 100_000;
export const MAX_IMPORT_SESSIONS = 50_000;

export function googleConfig() {
  const clientId = process.env.GOOGLE_CLIENT_ID || "";
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET || "";
  return {
    configured: Boolean(clientId && clientSecret),
    clientId,
    clientSecret,
    signinEnabled: process.env.PULSE_GOOGLE_SIGNIN === "true"
      && Boolean(clientId && clientSecret),
    signinAllowedDomain: (process.env.GOOGLE_SIGNIN_ALLOWED_DOMAIN || "")
      .trim().toLowerCase() || null,
    adsDeveloperToken: process.env.GOOGLE_ADS_DEVELOPER_TOKEN || "",
    adsLoginCustomerId: (process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID || "")
      .replace(/[^0-9]/g, "") || null,
    adsApiVersion: (process.env.GOOGLE_ADS_API_VERSION || "v19")
      .replace(/[^a-z0-9]/gi, "") || "v19",
  };
}

export function requireGoogleConfig() {
  const config = googleConfig();
  if (!config.configured) {
    throw new ApiError(503, "config-required",
      "Google is not configured on this install. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, then restart Pulse.");
  }
  return config;
}

export function publicOrigin(req: Request) {
  const fromEnv = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
  if (fromEnv) return fromEnv;
  return new URL(req.url).origin;
}

export function googleRedirectUri(req: Request) {
  return (process.env.GOOGLE_REDIRECT_URI || "").trim()
    || `${publicOrigin(req)}/api/google/callback`;
}

export function googleSigninRedirectUri(req: Request) {
  return (process.env.GOOGLE_SIGNIN_REDIRECT_URI || "").trim()
    || `${publicOrigin(req)}/api/auth/google/callback`;
}

// --- Token encryption at rest -------------------------------------------
// AES-256-GCM with a key derived from APP_SECRET, domain separated from
// the two-factor key so one ciphertext cannot be replayed as the other.

function tokenKey() {
  const value = process.env.APP_SECRET;
  if (process.env.NODE_ENV === "production" && (!value || value.length < 32)) {
    throw new Error("APP_SECRET must be set to a long random value in production");
  }
  return createHash("sha256")
    .update(`pulse-google-tokens:${value || "pulse-development-secret"}`)
    .digest();
}

export function encryptToken(plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", tokenKey(), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["g1", iv.toString("base64"), cipher.getAuthTag().toString("base64"),
    body.toString("base64")].join(":");
}

export function decryptToken(stored: string) {
  const [version, iv, tag, body] = stored.split(":");
  if (version !== "g1" || !iv || !tag || !body) throw new Error("Unknown token format");
  const decipher = createDecipheriv("aes-256-gcm", tokenKey(), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(body, "base64")), decipher.final(),
  ]).toString("utf8");
}

// --- OAuth state cookie ---------------------------------------------------
// The state value, PKCE verifier and nonce travel in a short lived signed
// httpOnly cookie. The callback must present a state that matches the
// cookie, which is what stops a forged callback from connecting an
// attacker's Google account to someone else's website.

export const OAUTH_STATE_COOKIE = "pulse_oauth_state";

export type OAuthStatePayload = {
  purpose: "google-connect" | "google-signin" | "oidc-signin";
  state: string;
  nonce: string;
  codeVerifier: string;
  websiteId?: string;
  userId?: string;
  returnTo?: string;
};

export function makePkce() {
  const codeVerifier = randomBytes(32).toString("base64url");
  return { codeVerifier, codeChallenge: pkceChallenge(codeVerifier) };
}

export function pkceChallenge(codeVerifier: string) {
  return createHash("sha256").update(codeVerifier).digest("base64url");
}

export function randomToken(bytes = 24) {
  return randomBytes(bytes).toString("base64url");
}

function stateSecret() {
  const value = process.env.APP_SECRET;
  if (process.env.NODE_ENV === "production" && (!value || value.length < 32)) {
    throw new Error("APP_SECRET must be set to a long random value in production");
  }
  return new TextEncoder().encode(`pulse-oauth-state:${value || "pulse-development-secret"}`);
}

export async function signOAuthState(payload: OAuthStatePayload) {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(stateSecret());
}

export function oauthStateCookieOptions() {
  return {
    httpOnly: true, sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/", maxAge: 600,
  };
}

export async function readOAuthState(
  req: Request, presentedState: string | null, purpose: OAuthStatePayload["purpose"],
): Promise<OAuthStatePayload> {
  const cookie = req.headers.get("cookie") || "";
  let raw = "";
  for (const part of cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === OAUTH_STATE_COOKIE) raw = decodeURIComponent(rest.join("="));
  }
  if (!raw || !presentedState) {
    throw badRequest("This sign-in link has expired. Start again from Pulse.");
  }
  let payload: Record<string, unknown>;
  try {
    payload = (await jwtVerify(raw, stateSecret(), { algorithms: ["HS256"] })).payload;
  } catch {
    throw badRequest("This sign-in link has expired. Start again from Pulse.");
  }
  const expected = Buffer.from(String(payload.state || ""));
  const presented = Buffer.from(presentedState);
  if (payload.purpose !== purpose || expected.length !== presented.length
    || !timingSafeEqual(expected, presented)) {
    throw badRequest("This sign-in link does not match the one Pulse started. Start again from Pulse.");
  }
  return payload as unknown as OAuthStatePayload;
}

// --- Google OAuth endpoints ----------------------------------------------

export function buildGoogleAuthUrl(args: {
  clientId: string; redirectUri: string; state: string; nonce: string;
  codeChallenge: string; scopes: string[]; loginHint?: string;
}) {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", args.clientId);
  url.searchParams.set("redirect_uri", args.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", args.scopes.join(" "));
  url.searchParams.set("state", args.state);
  url.searchParams.set("nonce", args.nonce);
  url.searchParams.set("code_challenge", args.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  // offline + consent is what makes Google return a refresh token, which
  // the import and Search Console reads need after the first hour.
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  if (args.loginHint) url.searchParams.set("login_hint", args.loginHint);
  return url.toString();
}

export type GoogleTokens = {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number;
  scope: string;
  idToken: string | null;
};

type FetchLike = typeof fetch;

async function tokenRequest(
  body: Record<string, string>, fetchImpl: FetchLike,
): Promise<GoogleTokens> {
  const res = await fetchImpl("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body).toString(),
  });
  const data = await res.json().catch(() => ({})) as Record<string, unknown>;
  if (!res.ok || typeof data.access_token !== "string") {
    throw new ApiError(502, "google-error",
      "Google refused the token exchange. Check the client secret and redirect URI, then connect again.");
  }
  return {
    accessToken: data.access_token,
    refreshToken: typeof data.refresh_token === "string" ? data.refresh_token : null,
    expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    scope: typeof data.scope === "string" ? data.scope : "",
    idToken: typeof data.id_token === "string" ? data.id_token : null,
  };
}

export function exchangeGoogleCode(args: {
  code: string; clientId: string; clientSecret: string;
  redirectUri: string; codeVerifier: string;
}, fetchImpl: FetchLike = fetch) {
  return tokenRequest({
    grant_type: "authorization_code",
    code: args.code,
    client_id: args.clientId,
    client_secret: args.clientSecret,
    redirect_uri: args.redirectUri,
    code_verifier: args.codeVerifier,
  }, fetchImpl);
}

export function refreshGoogleToken(args: {
  refreshToken: string; clientId: string; clientSecret: string;
}, fetchImpl: FetchLike = fetch) {
  return tokenRequest({
    grant_type: "refresh_token",
    refresh_token: args.refreshToken,
    client_id: args.clientId,
    client_secret: args.clientSecret,
  }, fetchImpl);
}

// Verified identity from the ID token. Signature check against Google's
// published keys, plus issuer, audience, expiry and nonce. The email is
// only trusted when Google says it is verified.
export async function verifyGoogleIdToken(
  idToken: string, clientId: string, nonce: string,
) {
  const { createRemoteJWKSet } = await import("jose");
  const jwks = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
  let payload: Record<string, unknown>;
  try {
    payload = (await jwtVerify(idToken, jwks, {
      issuer: ["https://accounts.google.com", "accounts.google.com"],
      audience: clientId,
    })).payload as Record<string, unknown>;
  } catch {
    throw new ApiError(401, "unauthorized", "Google sign-in could not be verified");
  }
  if (payload.nonce !== nonce) {
    throw new ApiError(401, "unauthorized", "Google sign-in could not be verified");
  }
  const email = typeof payload.email === "string" ? payload.email.toLowerCase() : "";
  const emailVerified = payload.email_verified === true || payload.email_verified === "true";
  return {
    email, emailVerified,
    name: typeof payload.name === "string" ? payload.name : null,
    hostedDomain: typeof payload.hd === "string" ? payload.hd.toLowerCase() : null,
  };
}

// --- Stored connection (AppSetting JSON, no schema change) ---------------

export type GoogleConnection = {
  accessTokenEnc: string;
  refreshTokenEnc: string | null;
  expiresAt: number;
  scope: string;
  email: string | null;
  connectedBy: string;
  connectedAt: string;
  propertyId: string | null;
  propertyName: string | null;
  searchConsoleSite: string | null;
  adsCustomerId?: string | null;
};

const connectionKey = (websiteId: string) => `google_connection:${websiteId}`;

export async function loadGoogleConnection(websiteId: string) {
  const row = await prisma.appSetting.findUnique({ where: { key: connectionKey(websiteId) } });
  if (!row) return null;
  try { return JSON.parse(row.value) as GoogleConnection; } catch { return null; }
}

export async function saveGoogleConnection(websiteId: string, connection: GoogleConnection) {
  const value = JSON.stringify(connection);
  await prisma.appSetting.upsert({
    where: { key: connectionKey(websiteId) },
    create: { key: connectionKey(websiteId), value },
    update: { value },
  });
}

export async function deleteGoogleConnection(websiteId: string) {
  await prisma.appSetting.deleteMany({ where: { key: connectionKey(websiteId) } });
}

// Returns a usable access token, refreshing and persisting rotation when
// the stored one is about to expire.
export async function googleAccessToken(websiteId: string, fetchImpl: FetchLike = fetch) {
  const config = requireGoogleConfig();
  const connection = await loadGoogleConnection(websiteId);
  if (!connection) {
    throw new ApiError(400, "not-connected",
      "Google is not connected to this website yet. Connect it first.");
  }
  if (connection.expiresAt > Date.now() + 60_000) {
    return { token: decryptToken(connection.accessTokenEnc), connection };
  }
  if (!connection.refreshTokenEnc) {
    throw new ApiError(400, "not-connected",
      "The Google connection has expired and has no refresh token. Connect Google again.");
  }
  const refreshed = await refreshGoogleToken({
    refreshToken: decryptToken(connection.refreshTokenEnc),
    clientId: config.clientId, clientSecret: config.clientSecret,
  }, fetchImpl);
  const updated: GoogleConnection = {
    ...connection,
    accessTokenEnc: encryptToken(refreshed.accessToken),
    refreshTokenEnc: refreshed.refreshToken
      ? encryptToken(refreshed.refreshToken) : connection.refreshTokenEnc,
    expiresAt: refreshed.expiresAt,
    scope: refreshed.scope || connection.scope,
  };
  await saveGoogleConnection(websiteId, updated);
  return { token: refreshed.accessToken, connection: updated };
}

async function googleJson(
  url: string, token: string, init: RequestInit = {}, fetchImpl: FetchLike = fetch,
) {
  const res = await fetchImpl(url, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      ...(init.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({})) as Record<string, unknown>;
  if (!res.ok) {
    const message = (data.error as { message?: string } | undefined)?.message;
    throw new ApiError(res.status === 403 ? 403 : 502, "google-error",
      message ? `Google said: ${message}` : "Google returned an error for that request.");
  }
  return data;
}

// --- GA4 ------------------------------------------------------------------

export type Ga4Property = { propertyId: string; displayName: string; accountName: string };

export function parseGa4Properties(data: Record<string, unknown>): Ga4Property[] {
  const out: Ga4Property[] = [];
  const accounts = Array.isArray(data.accountSummaries) ? data.accountSummaries : [];
  for (const account of accounts as Record<string, unknown>[]) {
    const properties = Array.isArray(account.propertySummaries)
      ? account.propertySummaries : [];
    for (const property of properties as Record<string, unknown>[]) {
      const resource = String(property.property || "");
      const propertyId = resource.replace(/^properties\//, "");
      if (!/^\d+$/.test(propertyId)) continue;
      out.push({
        propertyId,
        displayName: String(property.displayName || `Property ${propertyId}`),
        accountName: String(account.displayName || ""),
      });
    }
  }
  return out;
}

export async function listGa4Properties(token: string, fetchImpl: FetchLike = fetch) {
  const data = await googleJson(
    "https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200",
    token, {}, fetchImpl,
  );
  return parseGa4Properties(data);
}

export type Ga4Row = {
  date: string; pagePath: string; source: string; medium: string;
  pageviews: number; sessions: number; users: number;
};

export function parseGa4Report(data: Record<string, unknown>): Ga4Row[] {
  const rows = Array.isArray(data.rows) ? data.rows : [];
  return (rows as Record<string, unknown>[]).map((row) => {
    const dims = (row.dimensionValues as { value?: string }[] | undefined) || [];
    const metrics = (row.metricValues as { value?: string }[] | undefined) || [];
    const num = (index: number) => Math.max(0, Math.floor(Number(metrics[index]?.value) || 0));
    return {
      date: String(dims[0]?.value || ""),
      pagePath: String(dims[1]?.value || "/"),
      source: String(dims[2]?.value || "(direct)"),
      medium: String(dims[3]?.value || "(none)"),
      pageviews: num(0), sessions: num(1), users: num(2),
    };
  }).filter((row) => /^\d{8}$/.test(row.date));
}

export async function fetchGa4DailyRows(args: {
  token: string; propertyId: string; startDate: string; endDate: string;
}, fetchImpl: FetchLike = fetch) {
  if (!/^\d+$/.test(args.propertyId)) throw badRequest("Choose a GA4 property first");
  const rows: Ga4Row[] = [];
  const pageSize = 10_000;
  for (let offset = 0; offset < 50_000; offset += pageSize) {
    const data = await googleJson(
      `https://analyticsdata.googleapis.com/v1beta/properties/${args.propertyId}:runReport`,
      args.token,
      {
        method: "POST",
        body: JSON.stringify({
          dateRanges: [{ startDate: args.startDate, endDate: args.endDate }],
          dimensions: [
            { name: "date" }, { name: "pagePath" },
            { name: "sessionSource" }, { name: "sessionMedium" },
          ],
          metrics: [
            { name: "screenPageViews" }, { name: "sessions" }, { name: "totalUsers" },
          ],
          limit: pageSize, offset,
          orderBys: [{ dimension: { dimensionName: "date" } }],
        }),
      },
      fetchImpl,
    );
    const page = parseGa4Report(data);
    rows.push(...page);
    const total = Number(data.rowCount) || page.length;
    if (rows.length >= total || page.length < pageSize) break;
  }
  return rows;
}

// Maps aggregate GA4 rows into the same session and event shape the CSV
// importer writes (tag "imported-ga4" so the import can be forgotten as
// one unit). GA4 only returns daily totals, so event times inside a day
// are spread deterministically and are placeholders, not real visit
// times. Session counts are recreated per row up to the caps; visitor
// identity cannot be recreated from aggregates and is not invented.
// Deterministic ids make re-running the same range a no-op.
export function mapGa4RowsToImport(args: {
  websiteId: string; propertyId: string; hostname: string | null; rows: Ga4Row[];
}) {
  const sessions = new Map<string, Record<string, unknown>>();
  const events: Record<string, unknown>[] = [];
  let pageviewsTotal = 0;
  let sessionsTotal = 0;
  let skippedEvents = 0;
  let skippedSessions = 0;

  for (const row of args.rows) {
    pageviewsTotal += row.pageviews;
    sessionsTotal += row.sessions;
    if (!row.pageviews) continue;
    const day = `${row.date.slice(0, 4)}-${row.date.slice(4, 6)}-${row.date.slice(6, 8)}`;
    const dayStart = Date.parse(`${day}T00:00:00.000Z`);
    if (Number.isNaN(dayStart)) continue;
    let path = row.pagePath.split(/[?#]/)[0] || "/";
    if (!path.startsWith("/")) path = `/${path}`;
    path = path.slice(0, 500);
    const direct = row.source === "(direct)" || row.source === "(not set)";
    const utmSource = direct ? null : row.source.slice(0, 200);
    const utmMedium = row.medium === "(none)" || row.medium === "(not set)"
      ? null : row.medium.slice(0, 200);
    const referrerDomain = utmSource && /^[a-z0-9.-]{1,253}$/i.test(utmSource)
      && utmSource.includes(".") ? utmSource.toLowerCase() : null;

    const wantedSessions = Math.max(1, Math.min(row.sessions || 1, row.pageviews));
    const sessionIds: string[] = [];
    for (let i = 0; i < wantedSessions; i += 1) {
      if (sessions.size >= MAX_IMPORT_SESSIONS) { skippedSessions += wantedSessions - i; break; }
      const key = `${args.propertyId}:${day}:${row.source}:${row.medium}:${i}`;
      const sessionId = uuidFromString(`ga4-session:${args.websiteId}:${key}`);
      sessionIds.push(sessionId);
      if (!sessions.has(sessionId)) {
        sessions.set(sessionId, {
          id: sessionId, websiteId: args.websiteId,
          distinctId: `${GA4_SESSION_PREFIX}${key}`,
          createdAt: new Date(dayStart),
        });
      }
    }
    if (!sessionIds.length) { skippedEvents += row.pageviews; continue; }

    for (let i = 0; i < row.pageviews; i += 1) {
      if (events.length >= MAX_IMPORT_EVENTS) {
        skippedEvents += row.pageviews - i;
        break;
      }
      const sessionId = sessionIds[i % sessionIds.length];
      // Spread through the day so hourly charts are not one spike at
      // midnight. Still an aggregate placeholder, documented as such.
      const at = new Date(dayStart + ((i * 613) % 86_400) * 1000);
      events.push({
        id: uuidFromString(
          `ga4-event:${args.websiteId}:${args.propertyId}:${day}:${path}:${row.source}:${row.medium}:${i}`,
        ),
        websiteId: args.websiteId, sessionId,
        visitId: uuidFromString(`ga4-visit:${sessionId}:${day}`),
        urlPath: path, utmSource, utmMedium, referrerDomain,
        eventType: 1, eventName: null,
        hostname: args.hostname, tag: GA4_IMPORT_TAG, createdAt: at,
      });
    }
  }
  return {
    sessions: [...sessions.values()], events,
    pageviewsTotal, sessionsTotal, skippedEvents, skippedSessions,
  };
}

// --- Search Console --------------------------------------------------------

export type SearchConsoleSite = { siteUrl: string; permissionLevel: string };

export function parseSearchConsoleSites(data: Record<string, unknown>): SearchConsoleSite[] {
  const entries = Array.isArray(data.siteEntry) ? data.siteEntry : [];
  return (entries as Record<string, unknown>[])
    .map((entry) => ({
      siteUrl: String(entry.siteUrl || ""),
      permissionLevel: String(entry.permissionLevel || ""),
    }))
    .filter((entry) => entry.siteUrl);
}

export async function listSearchConsoleSites(token: string, fetchImpl: FetchLike = fetch) {
  const data = await googleJson(
    "https://www.googleapis.com/webmasters/v3/sites", token, {}, fetchImpl,
  );
  return parseSearchConsoleSites(data);
}

export type SearchConsoleRow = {
  query: string | null; page: string | null;
  clicks: number; impressions: number; ctr: number; position: number;
};

export function parseSearchConsoleRows(
  data: Record<string, unknown>, dimensions: string[],
): SearchConsoleRow[] {
  const rows = Array.isArray(data.rows) ? data.rows : [];
  return (rows as Record<string, unknown>[]).map((row) => {
    const keys = Array.isArray(row.keys) ? row.keys.map(String) : [];
    const byDimension = (name: string) => {
      const index = dimensions.indexOf(name);
      return index >= 0 && keys[index] ? keys[index] : null;
    };
    return {
      query: byDimension("query"),
      page: byDimension("page"),
      clicks: Number(row.clicks) || 0,
      impressions: Number(row.impressions) || 0,
      ctr: Number(row.ctr) || 0,
      position: Number(row.position) || 0,
    };
  });
}

export async function querySearchConsole(args: {
  token: string; siteUrl: string; startDate: string; endDate: string;
  dimensions: ("query" | "page")[]; rowLimit?: number;
}, fetchImpl: FetchLike = fetch) {
  const data = await googleJson(
    `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(args.siteUrl)}/searchAnalytics/query`,
    args.token,
    {
      method: "POST",
      body: JSON.stringify({
        startDate: args.startDate, endDate: args.endDate,
        dimensions: args.dimensions,
        rowLimit: Math.min(Math.max(args.rowLimit || 100, 1), 1000),
        dataState: "final",
      }),
    },
    fetchImpl,
  );
  return parseSearchConsoleRows(data, args.dimensions);
}

export function isoDaysAgo(days: number) {
  return new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
}

// --- Google Ads -------------------------------------------------------------
// Read-only campaign reporting over the same Google connection. The Ads
// API additionally needs a developer token from a manager account; that
// is a credential setup step, surfaced plainly in the UI, and without it
// this section reports config-required rather than empty numbers.

export type AdsCustomer = { customerId: string };

export function parseAdsCustomers(data: Record<string, unknown>): AdsCustomer[] {
  const names = Array.isArray(data.resourceNames) ? data.resourceNames : [];
  return names
    .map((name) => String(name).replace(/^customers\//, ""))
    .filter((id) => /^\d+$/.test(id))
    .map((customerId) => ({ customerId }));
}

export type AdsCampaignRow = {
  campaignId: string; campaignName: string; status: string;
  impressions: number; clicks: number; costMicros: number;
  conversions: number; ctr: number; averageCpcMicros: number;
};

export function parseAdsCampaignRows(payload: unknown): AdsCampaignRow[] {
  // searchStream returns an array of batches, each with results.
  const batches = Array.isArray(payload) ? payload : [payload];
  const rows: AdsCampaignRow[] = [];
  for (const batch of batches as Record<string, unknown>[]) {
    const results = Array.isArray(batch?.results) ? batch.results : [];
    for (const result of results as Record<string, unknown>[]) {
      const campaign = (result.campaign || {}) as Record<string, unknown>;
      const metrics = (result.metrics || {}) as Record<string, unknown>;
      rows.push({
        campaignId: String(campaign.id || ""),
        campaignName: String(campaign.name || "Unnamed campaign"),
        status: String(campaign.status || ""),
        impressions: Number(metrics.impressions) || 0,
        clicks: Number(metrics.clicks) || 0,
        costMicros: Number(metrics.costMicros) || 0,
        conversions: Number(metrics.conversions) || 0,
        ctr: Number(metrics.ctr) || 0,
        averageCpcMicros: Number(metrics.averageCpc) || 0,
      });
    }
  }
  return rows;
}

function adsHeaders(token: string) {
  const config = googleConfig();
  if (!config.adsDeveloperToken) {
    throw new ApiError(503, "config-required",
      "Google Ads needs a developer token. Set GOOGLE_ADS_DEVELOPER_TOKEN from your Google Ads manager account, then restart Pulse.");
  }
  const headers: Record<string, string> = {
    authorization: `Bearer ${token}`,
    "developer-token": config.adsDeveloperToken,
    "content-type": "application/json",
  };
  if (config.adsLoginCustomerId) {
    headers["login-customer-id"] = config.adsLoginCustomerId;
  }
  return headers;
}

async function adsJson(url: string, token: string, init: RequestInit, fetchImpl: FetchLike) {
  const res = await fetchImpl(url, { ...init, headers: adsHeaders(token) });
  const data = await res.json().catch(() => ({})) as Record<string, unknown>;
  if (!res.ok) {
    const error = data.error as { message?: string } | undefined;
    throw new ApiError(res.status === 403 ? 403 : 502, "google-ads-error",
      error?.message ? `Google Ads said: ${error.message}`
        : "Google Ads returned an error for that request.");
  }
  return data;
}

export async function listAdsCustomers(token: string, fetchImpl: FetchLike = fetch) {
  const version = googleConfig().adsApiVersion;
  const data = await adsJson(
    `https://googleads.googleapis.com/${version}/customers:listAccessibleCustomers`,
    token, { method: "GET" }, fetchImpl,
  );
  return parseAdsCustomers(data);
}

export async function fetchAdsCampaigns(args: {
  token: string; customerId: string; days: number;
}, fetchImpl: FetchLike = fetch) {
  if (!/^\d+$/.test(args.customerId)) throw badRequest("Choose a Google Ads account first");
  const days = Math.min(Math.max(Math.floor(args.days) || 30, 1), 365);
  const version = googleConfig().adsApiVersion;
  // GAQL over the campaign resource. Dates are computed here, never
  // taken from the caller as query text.
  const query = [
    "SELECT campaign.id, campaign.name, campaign.status,",
    "metrics.impressions, metrics.clicks, metrics.cost_micros,",
    "metrics.conversions, metrics.ctr, metrics.average_cpc",
    "FROM campaign",
    `WHERE segments.date BETWEEN '${isoDaysAgo(days)}' AND '${isoDaysAgo(0)}'`,
    "ORDER BY metrics.cost_micros DESC",
  ].join(" ");
  const data = await adsJson(
    `https://googleads.googleapis.com/${version}/customers/${args.customerId}/googleAds:searchStream`,
    args.token,
    { method: "POST", body: JSON.stringify({ query }) },
    fetchImpl,
  );
  return parseAdsCampaignRows(data);
}
