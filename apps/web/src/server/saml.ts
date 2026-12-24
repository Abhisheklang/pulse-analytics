import { ApiError } from "./errors";

// SAML assertion verification and replay protection, kept free of
// database imports so it can be unit tested directly. server/sso
// re-exports these for the routes.

// Replay protection: a signed assertion is a bearer credential until it
// expires, so each assertion id is accepted once. Pending AuthnRequest
// ids are remembered the same way, and an InResponseTo that names a
// request this install never issued (or already consumed) is refused.
// Both caches are per-process; a multi-instance install should run SAML
// behind sticky sessions or accept that replay protection is per node.
const samlSeenAssertions = new Map<string, number>();
const samlPendingRequests = new Map<string, number>();

function pruneSamlCaches(now: number) {
  for (const [id, expiresAt] of samlSeenAssertions) {
    if (expiresAt <= now) samlSeenAssertions.delete(id);
  }
  for (const [id, expiresAt] of samlPendingRequests) {
    if (expiresAt <= now) samlPendingRequests.delete(id);
  }
  if (samlSeenAssertions.size > 10000) samlSeenAssertions.clear();
  if (samlPendingRequests.size > 10000) samlPendingRequests.clear();
}

export function registerSamlRequest(requestId: string, now = Date.now()) {
  pruneSamlCaches(now);
  samlPendingRequests.set(requestId, now + 10 * 60 * 1000);
}

export function claimSamlAssertion(
  assertionId: string, expiresAt: number, inResponseTo: string | null,
  now = Date.now(),
): boolean {
  pruneSamlCaches(now);
  if (samlSeenAssertions.has(assertionId)) return false;
  if (inResponseTo) {
    const pending = samlPendingRequests.get(inResponseTo);
    if (!pending || pending <= now) return false;
    samlPendingRequests.delete(inResponseTo);
  }
  samlSeenAssertions.set(assertionId, Math.max(expiresAt, now + 60 * 1000));
  return true;
}


// Verify a SAML response with xml-crypto against the configured IdP
// certificate. Only content inside a signed reference is trusted, which
// is the standard defence against signature wrapping: an unsigned
// assertion smuggled beside a signed one is never read.
export function verifySamlResponse(args: {
  xml: string; certificate: string; idpEntityId: string;
  spEntityId: string; acsUrl: string; now?: Date;
}): { email: string; assertionId: string; expiresAt: number; inResponseTo: string | null } {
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
  const reject = (message: string): never => {
    throw new ApiError(401, "unauthorized", message);
  };
  // Every check is unconditional. An assertion that omits Issuer,
  // Audience, Conditions or Recipient is refused, not waved through:
  // those omissions are exactly what cross-service replay relies on.
  const issuer = text("Issuer");
  if (!issuer || issuer !== args.idpEntityId) {
    reject("The SAML issuer does not match the configured identity provider.");
  }
  const audiences = [...signed.getElementsByTagNameNS("*", "Audience")]
    .map((node) => (node.textContent || "").trim()).filter(Boolean);
  if (!audiences.includes(args.spEntityId)) {
    reject("The SAML assertion was issued for a different service.");
  }
  const conditions = signed.getElementsByTagNameNS("*", "Conditions")[0];
  const now = (args.now ?? new Date()).getTime();
  const notBefore = conditions?.getAttribute("NotBefore");
  const notOnOrAfter = conditions?.getAttribute("NotOnOrAfter");
  if (!conditions || !notOnOrAfter || Number.isNaN(Date.parse(notOnOrAfter))) {
    reject("The SAML assertion has no expiry and was refused.");
  }
  const expiresAt = Date.parse(notOnOrAfter as string);
  if (expiresAt - now > 24 * 3600 * 1000) {
    reject("The SAML assertion is valid for too long and was refused.");
  }
  if (notBefore && (Number.isNaN(Date.parse(notBefore))
    || now < Date.parse(notBefore) - 300_000)) {
    reject("The SAML assertion is not valid yet.");
  }
  if (now > expiresAt + 300_000) {
    reject("The SAML assertion has expired.");
  }
  const confirmation = signed.getElementsByTagNameNS("*", "SubjectConfirmationData")[0];
  const recipient = confirmation?.getAttribute("Recipient");
  if (!recipient || recipient !== args.acsUrl) {
    reject("The SAML assertion was addressed to a different endpoint.");
  }
  const confirmationExpiry = confirmation?.getAttribute("NotOnOrAfter");
  if (confirmationExpiry && (Number.isNaN(Date.parse(confirmationExpiry))
    || now > Date.parse(confirmationExpiry) + 300_000)) {
    reject("The SAML assertion has expired.");
  }
  const assertion = signed.getElementsByTagNameNS("*", "Assertion")[0];
  const assertionId = assertion?.getAttribute("ID") || "";
  if (!assertionId) {
    reject("The SAML assertion has no id and was refused.");
  }
  const inResponseTo = confirmation?.getAttribute("InResponseTo")
    || signed.getElementsByTagNameNS("*", "Response")[0]?.getAttribute("InResponseTo")
    || null;
  const email = text("NameID").toLowerCase();
  if (!email.includes("@")) {
    reject("The SAML assertion has no email NameID.");
  }
  return { email, assertionId, expiresAt, inResponseTo };
}

