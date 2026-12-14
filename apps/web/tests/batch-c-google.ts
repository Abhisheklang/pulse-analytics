// Batch C checks: Google mapping, token encryption, OAuth URL and
// token exchange with a mocked fetch, Search Console and Ads parsing,
// OIDC discovery parsing and SAML metadata. No server, database or
// network needed. Usage: npx tsx tests/batch-c-google.ts
process.env.APP_SECRET = "batch-c-test-secret-that-is-long-enough";

import {
  buildGoogleAuthUrl, decryptToken, encryptToken, exchangeGoogleCode,
  fetchAdsCampaigns, listAdsCustomers, mapGa4RowsToImport, parseAdsCampaignRows,
  parseAdsCustomers, parseGa4Properties, parseGa4Report,
  parseSearchConsoleRows, parseSearchConsoleSites, pkceChallenge,
  querySearchConsole, refreshGoogleToken,
} from "../src/server/google";
import {
  buildOidcAuthUrl, emailFromClaims, parseOidcDiscovery, samlMetadataXml,
} from "../src/server/sso";

let passed = 0;
const failures: string[] = [];
function check(name: string, condition: boolean, detail = "") {
  if (condition) { passed += 1; console.log(`ok - ${name}`); }
  else { failures.push(name); console.log(`FAIL - ${name} ${detail}`); }
}

async function main() {
  // Token encryption round trip and tamper rejection.
  const sealed = encryptToken("refresh-token-value");
  check("token encrypts to a versioned envelope", sealed.startsWith("g1:") && !sealed.includes("refresh-token"));
  check("token decrypts back", decryptToken(sealed) === "refresh-token-value");
  let tamperRejected = false;
  try { decryptToken(`${sealed.slice(0, -4)}AAAA`); } catch { tamperRejected = true; }
  check("tampered token is rejected", tamperRejected);

  // PKCE S256 against the RFC 7636 test vector.
  check("pkce challenge matches RFC vector",
    pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")
      === "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");

  // Auth URL carries state, nonce, PKCE and offline access.
  const authUrl = new URL(buildGoogleAuthUrl({
    clientId: "client-1", redirectUri: "https://pulse.example.com/api/google/callback",
    state: "state-1", nonce: "nonce-1", codeChallenge: "challenge-1",
    scopes: ["openid", "https://www.googleapis.com/auth/analytics.readonly"],
  }));
  check("auth url targets Google", authUrl.origin === "https://accounts.google.com");
  check("auth url carries state and nonce",
    authUrl.searchParams.get("state") === "state-1"
    && authUrl.searchParams.get("nonce") === "nonce-1");
  check("auth url carries pkce s256",
    authUrl.searchParams.get("code_challenge") === "challenge-1"
    && authUrl.searchParams.get("code_challenge_method") === "S256");
  check("auth url asks offline access for a refresh token",
    authUrl.searchParams.get("access_type") === "offline");

  // Token exchange and refresh with mocked fetch.
  const seen: { url: string; body: string }[] = [];
  const mockFetch = (async (url: string, init: RequestInit) => {
    seen.push({ url: String(url), body: String(init.body || "") });
    return new Response(JSON.stringify({
      access_token: "access-1", refresh_token: "refresh-1",
      expires_in: 3600, scope: "openid", id_token: "id-1",
    }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const exchanged = await exchangeGoogleCode({
    code: "code-1", clientId: "client-1", clientSecret: "secret-1",
    redirectUri: "https://pulse.example.com/api/google/callback",
    codeVerifier: "verifier-1",
  }, mockFetch);
  check("code exchange returns tokens",
    exchanged.accessToken === "access-1" && exchanged.refreshToken === "refresh-1");
  check("code exchange sends verifier and grant type",
    seen[0].body.includes("code_verifier=verifier-1")
    && seen[0].body.includes("grant_type=authorization_code"));
  const refreshed = await refreshGoogleToken({
    refreshToken: "refresh-1", clientId: "client-1", clientSecret: "secret-1",
  }, mockFetch);
  check("refresh returns a new access token", refreshed.accessToken === "access-1");
  check("refresh sends the refresh grant",
    seen[1].body.includes("grant_type=refresh_token"));

  const refusingFetch = (async () => new Response(
    JSON.stringify({ error: "invalid_grant" }), { status: 400 },
  )) as typeof fetch;
  let refused = false;
  try {
    await exchangeGoogleCode({
      code: "bad", clientId: "c", clientSecret: "s",
      redirectUri: "https://pulse.example.com/cb", codeVerifier: "v",
    }, refusingFetch);
  } catch { refused = true; }
  check("refused exchange throws instead of returning empty tokens", refused);

  // GA4 property and report parsing.
  const properties = parseGa4Properties({
    accountSummaries: [{
      displayName: "Acme", propertySummaries: [
        { property: "properties/123456", displayName: "Acme site" },
        { property: "properties/not-a-number", displayName: "Broken" },
      ],
    }],
  });
  check("ga4 properties parsed and invalid ids dropped",
    properties.length === 1 && properties[0].propertyId === "123456"
    && properties[0].accountName === "Acme");

  const rows = parseGa4Report({
    rows: [
      {
        dimensionValues: [
          { value: "20261201" }, { value: "/pricing" },
          { value: "google" }, { value: "organic" },
        ],
        metricValues: [{ value: "120" }, { value: "90" }, { value: "80" }],
      },
      {
        dimensionValues: [
          { value: "20261201" }, { value: "/" },
          { value: "(direct)" }, { value: "(none)" },
        ],
        metricValues: [{ value: "50" }, { value: "40" }, { value: "35" }],
      },
      {
        dimensionValues: [{ value: "bad" }, { value: "/" }, { value: "x" }, { value: "y" }],
        metricValues: [{ value: "1" }, { value: "1" }, { value: "1" }],
      },
    ],
  });
  check("ga4 report rows parsed, bad dates dropped",
    rows.length === 2 && rows[0].pageviews === 120 && rows[0].sessions === 90);

  // Mapping into Pulse sessions and events.
  const mapped = mapGa4RowsToImport({
    websiteId: "11111111-1111-4111-a111-111111111111",
    propertyId: "123456", hostname: "example.com", rows,
  });
  check("mapping expands pageviews into events", mapped.events.length === 170);
  check("mapping recreates session counts", mapped.sessions.length === 130);
  check("events carry the forget tag and path",
    mapped.events.every((e) => e.tag === "imported-ga4")
    && mapped.events.some((e) => e.urlPath === "/pricing" && e.utmSource === "google"));
  check("direct traffic has no utm source",
    mapped.events.filter((e) => e.urlPath === "/")
      .every((e) => e.utmSource === null && e.referrerDomain === null));
  check("sessions carry the forget prefix",
    mapped.sessions.every((s) => String(s.distinctId).startsWith("ga4-import:")));
  const remapped = mapGa4RowsToImport({
    websiteId: "11111111-1111-4111-a111-111111111111",
    propertyId: "123456", hostname: "example.com", rows,
  });
  check("mapping ids are deterministic for idempotent re-import",
    mapped.events[0].id === remapped.events[0].id
    && mapped.sessions[0].id === remapped.sessions[0].id);
  check("event times stay inside their day",
    mapped.events.every((e) => (e.createdAt as Date).toISOString().startsWith("2026-12-01")));

  // Search Console parsing and query with mocked fetch.
  const sites = parseSearchConsoleSites({
    siteEntry: [
      { siteUrl: "sc-domain:example.com", permissionLevel: "siteOwner" },
      { siteUrl: "", permissionLevel: "siteOwner" },
    ],
  });
  check("search console sites parsed", sites.length === 1);
  const scRows = parseSearchConsoleRows({
    rows: [{
      keys: ["pulse analytics", "https://example.com/"],
      clicks: 42, impressions: 1000, ctr: 0.042, position: 3.5,
    }],
  }, ["query", "page"]);
  check("search console rows mapped",
    scRows[0].query === "pulse analytics" && scRows[0].clicks === 42
    && scRows[0].position === 3.5);
  let scUrl = "";
  const scFetch = (async (url: string) => {
    scUrl = String(url);
    return new Response(JSON.stringify({ rows: [] }), { status: 200 });
  }) as typeof fetch;
  await querySearchConsole({
    token: "t", siteUrl: "sc-domain:example.com",
    startDate: "2026-11-01", endDate: "2026-11-28", dimensions: ["query"],
  }, scFetch);
  check("search console site url is encoded in the path",
    scUrl.includes(encodeURIComponent("sc-domain:example.com")));

  // Google Ads parsing and calls with mocked fetch.
  check("ads customers parsed",
    parseAdsCustomers({ resourceNames: ["customers/123", "customers/abc"] })
      .length === 1);
  const campaigns = parseAdsCampaignRows([{
    results: [{
      campaign: { id: "9", name: "Brand", status: "ENABLED" },
      metrics: {
        impressions: "1000", clicks: "50", costMicros: "25000000",
        conversions: 4.5, ctr: 0.05, averageCpc: "500000",
      },
    }],
  }]);
  check("ads campaign rows mapped",
    campaigns[0].campaignName === "Brand" && campaigns[0].costMicros === 25_000_000
    && campaigns[0].clicks === 50);

  process.env.GOOGLE_ADS_DEVELOPER_TOKEN = "dev-token-1";
  const adsSeen: { url: string; headers: Record<string, string>; body: string }[] = [];
  const adsFetch = (async (url: string, init: RequestInit) => {
    adsSeen.push({
      url: String(url),
      headers: init.headers as Record<string, string>,
      body: String(init.body || ""),
    });
    return new Response(JSON.stringify(
      String(url).includes("listAccessibleCustomers")
        ? { resourceNames: ["customers/1234567890"] }
        : [{ results: [] }],
    ), { status: 200 });
  }) as typeof fetch;
  const customers = await listAdsCustomers("access-1", adsFetch);
  check("ads customer list call works", customers[0].customerId === "1234567890");
  check("ads calls send the developer token header",
    adsSeen[0].headers["developer-token"] === "dev-token-1"
    && adsSeen[0].headers.authorization === "Bearer access-1");
  await fetchAdsCampaigns({ token: "access-1", customerId: "1234567890", days: 30 }, adsFetch);
  check("ads campaign query is GAQL over searchStream",
    adsSeen[1].url.includes("googleAds:searchStream")
    && adsSeen[1].body.includes("FROM campaign")
    && adsSeen[1].body.includes("metrics.cost_micros"));
  delete process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
  let tokenRequired = false;
  try { await listAdsCustomers("access-1", adsFetch); } catch { tokenRequired = true; }
  check("ads without a developer token is a config error, not empty data", tokenRequired);

  // OIDC discovery parsing and auth URL.
  const discovery = parseOidcDiscovery({
    issuer: "https://idp.example.com",
    authorization_endpoint: "https://idp.example.com/authorize",
    token_endpoint: "https://idp.example.com/token",
    jwks_uri: "https://idp.example.com/keys",
    userinfo_endpoint: "https://idp.example.com/userinfo",
  }, "https://idp.example.com/");
  check("oidc discovery parsed", discovery.tokenEndpoint.endsWith("/token"));
  let issuerMismatch = false;
  try {
    parseOidcDiscovery({
      issuer: "https://evil.example.com",
      authorization_endpoint: "https://evil.example.com/a",
      token_endpoint: "https://evil.example.com/t",
      jwks_uri: "https://evil.example.com/k",
    }, "https://idp.example.com");
  } catch { issuerMismatch = true; }
  check("oidc issuer mismatch is refused", issuerMismatch);
  const oidcUrl = new URL(buildOidcAuthUrl({
    discovery, clientId: "pulse", redirectUri: "https://pulse.example.com/api/auth/oidc/callback",
    state: "s", nonce: "n", codeChallenge: "c",
  }));
  check("oidc auth url carries pkce, state and nonce",
    oidcUrl.searchParams.get("code_challenge_method") === "S256"
    && oidcUrl.searchParams.get("state") === "s"
    && oidcUrl.searchParams.get("nonce") === "n");
  check("email claims need verification",
    emailFromClaims({ email: "A@Example.com", email_verified: true }).email === "a@example.com"
    && emailFromClaims({ email: "a@example.com" }).verified === false);

  // SAML metadata shape.
  const metadata = samlMetadataXml(
    new Request("https://pulse.example.com/api/auth/saml/metadata"),
    "https://pulse.example.com/api/auth/saml/metadata",
  );
  check("saml metadata advertises the ACS and signed assertions",
    metadata.includes("/api/auth/saml/acs")
    && metadata.includes('WantAssertionsSigned="true"'));

  console.log(`${passed} passed, ${failures.length} failed`);
  if (failures.length) process.exit(1);
}

main().catch((error) => { console.error(error); process.exit(1); });
