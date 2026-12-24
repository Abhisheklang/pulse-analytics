import {
  effectiveSsoConfig, requireSamlConfig, requireSamlOrigin, samlMetadataXml, samlSpEntityId,
} from "@/server/sso";
import { errorResponse } from "@/server/errors";

// Service provider metadata XML for the identity provider admin to
// import. Public by design: it carries only endpoint URLs.
export async function GET(req: Request) {
  try {
    const { saml } = await effectiveSsoConfig();
    const config = requireSamlConfig(saml);
    requireSamlOrigin();
    const xml = samlMetadataXml(req, samlSpEntityId(req, config.spEntityId));
    return new Response(xml, {
      headers: { "content-type": "application/samlmetadata+xml; charset=utf-8" },
    });
  } catch (error) { return errorResponse(error); }
}
