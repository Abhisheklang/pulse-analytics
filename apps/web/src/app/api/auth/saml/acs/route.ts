import { ApiError, errorResponse } from "@/server/errors";
import {
  effectiveSsoConfig, finishSignInRedirect, loginErrorRedirect,
  requireSamlConfig, samlAcsUrl, samlSpEntityId, userForVerifiedEmail,
  verifySamlResponse,
} from "@/server/sso";

// Assertion consumer service. The XML signature is verified against the
// configured identity provider certificate and only signed content is
// read. A verified email NameID must match an existing Pulse account.
export async function POST(req: Request) {
  try {
    const { saml } = await effectiveSsoConfig();
    const config = requireSamlConfig(saml);
    if (!config.idpCertificate) {
      throw new ApiError(503, "config-required",
        "SAML needs the identity provider signing certificate. Add it in admin SSO settings or SAML_IDP_CERTIFICATE.");
    }
    const form = await req.formData().catch(() => null);
    const response = form?.get("SAMLResponse");
    if (typeof response !== "string" || !response) {
      throw new ApiError(400, "bad-request", "No SAML response was posted");
    }
    const xml = Buffer.from(response, "base64").toString("utf8");
    const { email } = verifySamlResponse({
      xml, certificate: config.idpCertificate, idpEntityId: config.idpEntityId,
      spEntityId: samlSpEntityId(req, config.spEntityId), acsUrl: samlAcsUrl(req),
    });
    const user = await userForVerifiedEmail(email, null);
    return finishSignInRedirect(req, user);
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) {
      return loginErrorRedirect(req, error.message);
    }
    return errorResponse(error);
  }
}
