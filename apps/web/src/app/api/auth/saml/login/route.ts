import { NextResponse } from "next/server";
import { ApiError, errorResponse } from "@/server/errors";
import {
  buildSamlAuthnRequest, effectiveSsoConfig, requireSamlConfig, requireSamlOrigin,
  samlAcsUrl, samlSpEntityId,
} from "@/server/sso";

// SAML sign-in start: redirect to the identity provider with an
// AuthnRequest (HTTP-Redirect binding). Assertions must be signed.
export async function GET(req: Request) {
  try {
    const { saml } = await effectiveSsoConfig();
    const config = requireSamlConfig(saml);
    requireSamlOrigin();
    if (!config.idpCertificate) {
      throw new ApiError(503, "config-required",
        "SAML needs the identity provider signing certificate before sign-in can start.");
    }
    return NextResponse.redirect(buildSamlAuthnRequest({
      idpSsoUrl: config.idpSsoUrl,
      spEntityId: samlSpEntityId(req, config.spEntityId),
      acsUrl: samlAcsUrl(req),
    }));
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request) { return GET(req); }
