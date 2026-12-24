import { ApiError, errorResponse } from "@/server/errors";
import {
  claimSamlAssertion, effectiveSsoConfig, finishSignInRedirect,
  loginErrorRedirect, requireSamlConfig, requireSamlOrigin, samlAcsUrl,
  samlSpEntityId, userForVerifiedEmail, verifySamlResponse,
} from "@/server/sso";

// Assertion consumer service. The XML signature is verified against the
// configured identity provider certificate and only signed content is
// read. A verified email NameID must match an existing Pulse account.
export async function POST(req: Request) {
  try {
    const { saml } = await effectiveSsoConfig();
    const config = requireSamlConfig(saml);
    requireSamlOrigin();
    if (!config.idpCertificate) {
      throw new ApiError(503, "config-required",
        "SAML needs the identity provider signing certificate. Add it in admin SSO settings or SAML_IDP_CERTIFICATE.");
    }
    // Cap the body before parsing: assertions are small, and an
    // unbounded form read is a memory lever for unauthenticated callers.
    const declared = Number(req.headers.get("content-length") || 0);
    if (declared > 256 * 1024) {
      throw new ApiError(413, "too-large", "That SAML response is too large");
    }
    const rawBody = await req.text();
    if (rawBody.length > 256 * 1024) {
      throw new ApiError(413, "too-large", "That SAML response is too large");
    }
    const response = new URLSearchParams(rawBody).get("SAMLResponse");
    if (!response) {
      throw new ApiError(400, "bad-request", "No SAML response was posted");
    }
    const xml = Buffer.from(response, "base64").toString("utf8");
    if (xml.length > 192 * 1024) {
      throw new ApiError(413, "too-large", "That SAML response is too large");
    }
    const verified = verifySamlResponse({
      xml, certificate: config.idpCertificate, idpEntityId: config.idpEntityId,
      spEntityId: samlSpEntityId(req, config.spEntityId), acsUrl: samlAcsUrl(req),
    });
    if (!claimSamlAssertion(verified.assertionId, verified.expiresAt, verified.inResponseTo)) {
      throw new ApiError(401, "unauthorized",
        "That SAML assertion was already used or answers a request this install did not send.");
    }
    const { email } = verified;
    const user = await userForVerifiedEmail(email, null);
    return finishSignInRedirect(req, user);
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) {
      return loginErrorRedirect(req, error.message);
    }
    return errorResponse(error);
  }
}
