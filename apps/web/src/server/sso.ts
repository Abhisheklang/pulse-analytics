import { createRemoteJWKSet, jwtVerify } from "jose";
import { NextResponse } from "next/server";
import { prisma } from "./db";
import { ApiError, badRequest } from "./errors";
import { createPartialToken, createToken, SESSION_COOKIE } from "./auth";
import { twoFactorStatus } from "./twofactor";
import { assertPublicUrl } from "./netguard";
import { decryptToken, encryptToken, publicOrigin } from "./google";

// Single sign-on beyond the shared-secret token exchange in
// /api/auth/sso. Two protocols:
//
// OIDC: a real discovery plus authorization code flow with PKCE, state
// and nonce. The ID token signature is checked against the provider's
// published keys (jose is already a dependency), along with issuer,
// audience and nonce. A verified email is matched to an existing Pulse
// username. There is no public signup and no account creation here.
//
// SAML: configuration, SP metadata, AuthnRequest redirect and an ACS
// that verifies the XML signature with xml-crypto against the
// configured IdP certificate, reading only signed content.
//
// Configuration comes from the environment, or from the admin SSO
// settings screen stored as JSON in AppSetting (no schema change).
// Environment values win over stored ones. Secrets are encrypted at
// rest with the APP_SECRET derived key from the Google module.
//
// Environment:
//   OIDC_ISSUER            Issuer URL, for example https://idp.example.com
//   OIDC_CLIENT_ID         Client id registered at the provider.
//   OIDC_CLIENT_SECRET     Client secret. Server side only.
//   OIDC_REDIRECT_URI      Optional. Defaults to <origin>/api/auth/oidc/callback.
//   OIDC_LABEL             Optional login button label.
//   OIDC_ALLOWED_DOMAIN    Optional. Restricts sign-in to one email domain.
//   SAML_IDP_ENTITY_ID     Identity provider entity id.
//   SAML_IDP_SSO_URL       Identity provider single sign-on URL.
//   SAML_IDP_CERTIFICATE   Identity provider signing certificate (PEM or bare base64).
//   SAML_SP_ENTITY_ID      Optional. Defaults to <origin>/api/auth/saml/metadata.
//   SAML_LABEL             Optional label.

export type SsoConfig = {
  oidc: {
    issuer: string; clientId: string; clientSecretEnc: string | null;
    label: string; allowedDomain: string | null;
  } | null;
  saml: {
    idpEntityId: string; idpSsoUrl: string; idpCertificate: string;
    spEntityId: string | null; label: string;
  } | null;
};

const SSO_KEY = "sso_config";

export async function loadStoredSsoConfig(): Promise<SsoConfig> {
  const row = await prisma.appSetting.findUnique({ where: { key: SSO_KEY } });
  if (!row) return { oidc: null, saml: null };
  try {
    const parsed = JSON.parse(row.value) as SsoConfig;
    return { oidc: parsed.oidc || null, saml: parsed.saml || null };
  } catch {
    return { oidc: null, saml: null };
  }
}

export async function saveStoredSsoConfig(config: SsoConfig) {
  const value = JSON.stringify(config);
  await prisma.appSetting.upsert({
    where: { key: SSO_KEY },
    create: { key: SSO_KEY, value },
    update: { value },
  });
}

// Effective config: environment first, stored settings second. The
// returned secret is decrypted only on the server and never serialised
// into an API response (see publicSsoConfig).
export async function effectiveSsoConfig() {
  const stored = await loadStoredSsoConfig();
  const envOidc = process.env.OIDC_ISSUER && process.env.OIDC_CLIENT_ID
    ? {
      issuer: process.env.OIDC_ISSUER.replace(/\/+$/, ""),
      clientId: process.env.OIDC_CLIENT_ID,
      clientSecret: process.env.OIDC_CLIENT_SECRET || "",
      label: process.env.OIDC_LABEL || "Single sign-on",
      allowedDomain: (process.env.OIDC_ALLOWED_DOMAIN || "").toLowerCase() || null,
      source: "env" as const,
    }
    : null;
  const storedOidc = !envOidc && stored.oidc?.issuer && stored.oidc?.clientId
    ? {
      issuer: stored.oidc.issuer.replace(/\/+$/, ""),
      clientId: stored.oidc.clientId,
      clientSecret: stored.oidc.clientSecretEnc
        ? safeDecrypt(stored.oidc.clientSecretEnc) : "",
      label: stored.oidc.label || "Single sign-on",
      allowedDomain: stored.oidc.allowedDomain,
      source: "stored" as const,
    }
    : null;

  const envSaml = process.env.SAML_IDP_ENTITY_ID && process.env.SAML_IDP_SSO_URL
    ? {
      idpEntityId: process.env.SAML_IDP_ENTITY_ID,
      idpSsoUrl: process.env.SAML_IDP_SSO_URL,
      idpCertificate: process.env.SAML_IDP_CERTIFICATE || "",
      spEntityId: process.env.SAML_SP_ENTITY_ID || null,
      label: process.env.SAML_LABEL || "SAML single sign-on",
      source: "env" as const,
    }
    : null;
  const storedSaml = !envSaml && stored.saml?.idpEntityId && stored.saml?.idpSsoUrl
    ? { ...stored.saml, source: "stored" as const }
    : null;

  return { oidc: envOidc || storedOidc, saml: envSaml || storedSaml, stored };
}

function safeDecrypt(value: string) {
  try { return decryptToken(value); } catch { return ""; }
}

export function encryptSsoSecret(plain: string) {
  return encryptToken(plain);
}

// What the admin screen may see: everything except secret values.
export async function publicSsoConfig() {
  const { oidc, saml, stored } = await effectiveSsoConfig();
  return {
    oidc: oidc ? {
      configured: true, issuer: oidc.issuer, clientId: oidc.clientId,
      label: oidc.label, allowedDomain: oidc.allowedDomain,
      hasClientSecret: Boolean(oidc.clientSecret), source: oidc.source,
    } : { configured: false },
    saml: saml ? {
      configured: true, idpEntityId: saml.idpEntityId, idpSsoUrl: saml.idpSsoUrl,
      spEntityId: saml.spEntityId, label: saml.label,
      hasCertificate: Boolean(saml.idpCertificate), source: saml.source,
      // Honest state, shown in the UI as well.
      assertionVerification: saml.idpCertificate ? "xml-dsig" : "certificate-required",
    } : { configured: false },
    stored: {
      oidc: stored.oidc ? {
        issuer: stored.oidc.issuer, clientId: stored.oidc.clientId,
        label: stored.oidc.label, allowedDomain: stored.oidc.allowedDomain,
        hasClientSecret: Boolean(stored.oidc.clientSecretEnc),
      } : null,
      saml: stored.saml,
    },
  };
}

// --- OIDC -----------------------------------------------------------------

export type OidcDiscovery = {
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  jwksUri: string;
  userinfoEndpoint: string | null;
};

export function parseOidcDiscovery(
  data: Record<string, unknown>, expectedIssuer: string,
): OidcDiscovery {
  const issuer = String(data.issuer || "").replace(/\/+$/, "");
  if (!issuer || issuer !== expectedIssuer.replace(/\/+$/, "")) {
    throw new ApiError(502, "sso-error",
      "The identity provider discovery document names a different issuer than the one configured.");
  }
  const required = (name: string) => {
    const value = data[name];
    if (typeof value !== "string" || !value) {
      throw new ApiError(502, "sso-error",
        `The identity provider discovery document is missing ${name}.`);
    }
    return value;
  };
  return {
    issuer,
    authorizationEndpoint: required("authorization_endpoint"),
    tokenEndpoint: required("token_endpoint"),
    jwksUri: required("jwks_uri"),
    userinfoEndpoint: typeof data.userinfo_endpoint === "string"
      ? data.userinfo_endpoint : null,
  };
}

type FetchLike = typeof fetch;

async function guardedFetch(url: string, init: RequestInit, fetchImpl: FetchLike) {
  // Provider URLs come from admin or env config, and discovery can point
  // anywhere, so the same outbound guard as other delivery channels
  // applies. Redirects are refused rather than followed blindly.
  await assertPublicUrl(url);
  return fetchImpl(url, { ...init, redirect: "error" });
}

export async function discoverOidc(issuer: string, fetchImpl: FetchLike = fetch) {
  const url = `${issuer.replace(/\/+$/, "")}/.well-known/openid-configuration`;
  const res = await guardedFetch(url, { headers: { accept: "application/json" } }, fetchImpl);
  if (!res.ok) {
    throw new ApiError(502, "sso-error",
      "Could not read the identity provider discovery document. Check the issuer URL.");
  }
  return parseOidcDiscovery(await res.json() as Record<string, unknown>, issuer);
}

export function oidcRedirectUri(req: Request) {
  return (process.env.OIDC_REDIRECT_URI || "").trim()
    || `${publicOrigin(req)}/api/auth/oidc/callback`;
}

export function buildOidcAuthUrl(args: {
  discovery: OidcDiscovery; clientId: string; redirectUri: string;
  state: string; nonce: string; codeChallenge: string;
}) {
  const url = new URL(args.discovery.authorizationEndpoint);
  url.searchParams.set("client_id", args.clientId);
  url.searchParams.set("redirect_uri", args.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", args.state);
  url.searchParams.set("nonce", args.nonce);
  url.searchParams.set("code_challenge", args.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

export async function exchangeOidcCode(args: {
  discovery: OidcDiscovery; clientId: string; clientSecret: string;
  code: string; redirectUri: string; codeVerifier: string;
}, fetchImpl: FetchLike = fetch) {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: args.code,
    redirect_uri: args.redirectUri,
    code_verifier: args.codeVerifier,
    client_id: args.clientId,
  });
  const headers: Record<string, string> = {
    "content-type": "application/x-www-form-urlencoded",
    accept: "application/json",
  };
  if (args.clientSecret) {
    headers.authorization = `Basic ${Buffer.from(
      `${encodeURIComponent(args.clientId)}:${encodeURIComponent(args.clientSecret)}`,
    ).toString("base64")}`;
  }
  const res = await guardedFetch(args.discovery.tokenEndpoint, {
    method: "POST", headers, body: body.toString(),
  }, fetchImpl);
  const data = await res.json().catch(() => ({})) as Record<string, unknown>;
  if (!res.ok || typeof data.id_token !== "string") {
    throw new ApiError(502, "sso-error",
      "The identity provider refused the code exchange. Check the client secret and redirect URI.");
  }
  return {
    idToken: data.id_token,
    accessToken: typeof data.access_token === "string" ? data.access_token : null,
  };
}

export async function verifyOidcIdToken(args: {
  discovery: OidcDiscovery; idToken: string; clientId: string; nonce: string;
}) {
  await assertPublicUrl(args.discovery.jwksUri);
  const jwks = createRemoteJWKSet(new URL(args.discovery.jwksUri));
  let payload: Record<string, unknown>;
  try {
    payload = (await jwtVerify(args.idToken, jwks, {
      issuer: args.discovery.issuer,
      audience: args.clientId,
    })).payload as Record<string, unknown>;
  } catch {
    throw new ApiError(401, "unauthorized", "Single sign-on could not be verified");
  }
  if (payload.nonce !== args.nonce) {
    throw new ApiError(401, "unauthorized", "Single sign-on could not be verified");
  }
  return payload;
}

export function emailFromClaims(claims: Record<string, unknown>) {
  const email = typeof claims.email === "string" ? claims.email.toLowerCase() : "";
  const verified = claims.email_verified === true || claims.email_verified === "true";
  return { email, verified };
}

// --- Shared sign-in finish --------------------------------------------------
// Maps a verified email to an existing account whose username is that
// email. No account is created. Two-factor accounts still get their
// code step, and accounts that must enrol get the restricted setup
// session, exactly like password sign-in.

export async function userForVerifiedEmail(email: string, allowedDomain: string | null) {
  if (!email) {
    throw new ApiError(401, "unauthorized",
      "The identity provider did not return a verified email address.");
  }
  if (allowedDomain && !email.endsWith(`@${allowedDomain}`)) {
    throw new ApiError(403, "forbidden",
      "That email domain is not allowed to sign in to this Pulse install.");
  }
  const user = await prisma.user.findUnique({ where: { username: email } });
  if (!user || user.deletedAt) {
    throw new ApiError(401, "unauthorized",
      "No Pulse account uses that email address. Ask an admin to create the account first; sign-in does not create accounts.");
  }
  return user;
}

export async function finishSignInRedirect(
  req: Request, user: Awaited<ReturnType<typeof userForVerifiedEmail>>,
) {
  if (process.env.DISABLE_LOGIN) {
    throw new ApiError(403, "forbidden", "Login is disabled");
  }
  const status = await twoFactorStatus(user);
  const origin = publicOrigin(req);
  if (status.enabled) {
    // The partial token rides in the URL fragment, which browsers do not
    // send to servers. The two-factor page moves it into session storage
    // and clears the fragment.
    const partial = await createPartialToken(user);
    return NextResponse.redirect(`${origin}/login/two-factor#partial=${encodeURIComponent(partial)}`);
  }
  const token = await createToken(user, {
    scope: status.required ? "setup" : "full",
  });
  const res = NextResponse.redirect(`${origin}/websites`);
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/", maxAge: 30 * 86_400,
  });
  return res;
}

export function loginErrorRedirect(req: Request, message: string) {
  const url = new URL("/login", publicOrigin(req));
  url.searchParams.set("error", message.slice(0, 300));
  return NextResponse.redirect(url);
}

// --- SAML -------------------------------------------------------------------

export function samlSpEntityId(req: Request, configured: string | null) {
  return configured || `${publicOrigin(req)}/api/auth/saml/metadata`;
}

export function samlAcsUrl(req: Request) {
  return `${publicOrigin(req)}/api/auth/saml/acs`;
}

const xmlEscape = (value: string) => value
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&apos;");

// Service provider metadata an admin pastes into their identity
// provider. It advertises the ACS endpoint; until signature
// verification lands (see the header note) the ACS will not sign
// anyone in, and the metadata says nothing to the contrary.
export function samlMetadataXml(req: Request, spEntityId: string) {
  const acs = samlAcsUrl(req);
  return `<?xml version="1.0" encoding="UTF-8"?>
<EntityDescriptor xmlns="urn:oasis:names:tc:SAML:2.0:metadata" entityID="${xmlEscape(spEntityId)}">
  <SPSSODescriptor AuthnRequestsSigned="false" WantAssertionsSigned="true" protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">
    <NameIDFormat>urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress</NameIDFormat>
    <AssertionConsumerService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" Location="${xmlEscape(acs)}" index="0" isDefault="true"/>
  </SPSSODescriptor>
</EntityDescriptor>
`;
}

export function requireSamlConfig(saml: Awaited<ReturnType<typeof effectiveSsoConfig>>["saml"]) {
  if (!saml) {
    throw new ApiError(503, "config-required",
      "SAML is not configured on this install. Add the identity provider details in admin SSO settings or the SAML environment variables.");
  }
  return saml;
}

export { badRequest };

// Verify a SAML response with xml-crypto against the configured IdP
// certificate. Only content inside a signed reference is trusted, which
// is the standard defence against signature wrapping: an unsigned
// assertion smuggled beside a signed one is never read.
export function verifySamlResponse(args: {
  xml: string; certificate: string; idpEntityId: string;
  spEntityId: string; acsUrl: string; now?: Date;
}): { email: string } {
  const { SignedXml } = require("xml-crypto") as typeof import("xml-crypto");
  const { DOMParser } = require("@xmldom/xmldom") as typeof import("@xmldom/xmldom");
  const cert = args.certificate.includes("BEGIN CERTIFICATE")
    ? args.certificate
    : `-----BEGIN CERTIFICATE-----\n${args.certificate.replace(/\s+/g, "").replace(/(.{64})/g, "$1\n")}\n-----END CERTIFICATE-----`;
  const doc = new DOMParser().parseFromString(args.xml, "text/xml");
  const signatures = doc.getElementsByTagNameNS("http://www.w3.org/2000/09/xmldsig#", "Signature");
  if (!signatures.length) throw new ApiError(401, "unauthorized", "The SAML response is not signed.");
  let signedXml = "";
  for (let i = 0; i < signatures.length; i++) {
    const sig = new SignedXml({ publicCert: cert });
    sig.loadSignature(signatures[i] as never);
    if (sig.checkSignature(args.xml)) {
      signedXml = sig.getSignedReferences().join("\n");
      break;
    }
  }
  if (!signedXml) throw new ApiError(401, "unauthorized", "The SAML signature did not verify.");
  const signed = new DOMParser().parseFromString(`<root>${signedXml}</root>`, "text/xml");
  const text = (local: string) => {
    const nodes = signed.getElementsByTagNameNS("*", local);
    return nodes.length ? (nodes[0].textContent || "").trim() : "";
  };
  const issuer = text("Issuer");
  if (issuer && issuer !== args.idpEntityId) {
    throw new ApiError(401, "unauthorized", "The SAML issuer does not match the configured identity provider.");
  }
  const audience = text("Audience");
  if (audience && audience !== args.spEntityId) {
    throw new ApiError(401, "unauthorized", "The SAML assertion was issued for a different service.");
  }
  const conditions = signed.getElementsByTagNameNS("*", "Conditions")[0];
  const now = (args.now ?? new Date()).getTime();
  const notBefore = conditions?.getAttribute("NotBefore");
  const notOnOrAfter = conditions?.getAttribute("NotOnOrAfter");
  if (notBefore && now < Date.parse(notBefore) - 300_000) {
    throw new ApiError(401, "unauthorized", "The SAML assertion is not valid yet.");
  }
  if (notOnOrAfter && now > Date.parse(notOnOrAfter) + 300_000) {
    throw new ApiError(401, "unauthorized", "The SAML assertion has expired.");
  }
  const confirmation = signed.getElementsByTagNameNS("*", "SubjectConfirmationData")[0];
  const recipient = confirmation?.getAttribute("Recipient");
  if (recipient && recipient !== args.acsUrl) {
    throw new ApiError(401, "unauthorized", "The SAML assertion was addressed to a different endpoint.");
  }
  const email = text("NameID").toLowerCase();
  if (!email.includes("@")) {
    throw new ApiError(401, "unauthorized", "The SAML assertion has no email NameID.");
  }
  return { email };
}

export function buildSamlAuthnRequest(args: {
  idpSsoUrl: string; spEntityId: string; acsUrl: string;
}): string {
  const { deflateRawSync } = require("node:zlib") as typeof import("node:zlib");
  const { randomUUID } = require("node:crypto") as typeof import("node:crypto");
  const xml = `<samlp:AuthnRequest xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_${randomUUID()}" Version="2.0" IssueInstant="${new Date().toISOString()}" Destination="${xmlEscape(args.idpSsoUrl)}" AssertionConsumerServiceURL="${xmlEscape(args.acsUrl)}" ProtocolBinding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST"><saml:Issuer>${xmlEscape(args.spEntityId)}</saml:Issuer><samlp:NameIDPolicy Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress" AllowCreate="false"/></samlp:AuthnRequest>`;
  const encoded = deflateRawSync(Buffer.from(xml)).toString("base64");
  const url = new URL(args.idpSsoUrl);
  url.searchParams.set("SAMLRequest", encoded);
  return url.toString();
}
