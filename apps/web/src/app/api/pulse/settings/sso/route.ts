import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/server/auth";
import { badRequest, errorResponse, readJson } from "@/server/errors";
import { audit } from "@/server/wave5";
import { assertUrlShape } from "@/server/netguard";
import {
  encryptSsoSecret, loadStoredSsoConfig, publicSsoConfig,
  saveStoredSsoConfig, type SsoConfig,
} from "@/server/sso";

// Admin SSO configuration, stored as JSON in AppSetting. Secrets are
// write-only: responses carry hasClientSecret booleans, never values.
// A masked or empty secret on save keeps the stored one. Environment
// variables, when set, win over what is stored here.
export async function GET(req: Request) {
  try {
    await requireAdminUser(req);
    return NextResponse.json(await publicSsoConfig());
  } catch (error) { return errorResponse(error); }
}

const bodySchema = z.object({
  oidc: z.object({
    issuer: z.string().trim().max(500),
    clientId: z.string().trim().max(500),
    clientSecret: z.string().max(1000).optional(),
    label: z.string().trim().max(80).optional(),
    allowedDomain: z.string().trim().max(255).nullable().optional(),
  }).nullable().optional(),
  saml: z.object({
    idpEntityId: z.string().trim().max(500),
    idpSsoUrl: z.string().trim().max(500),
    idpCertificate: z.string().max(10000),
    spEntityId: z.string().trim().max(500).nullable().optional(),
    label: z.string().trim().max(80).optional(),
  }).nullable().optional(),
});

export async function PUT(req: Request) {
  try {
    const user = await requireAdminUser(req);
    const parsed = bodySchema.safeParse(await readJson(req));
    if (!parsed.success) throw badRequest("Check the SSO settings");
    const stored = await loadStoredSsoConfig();
    const next: SsoConfig = { ...stored };

    if (parsed.data.oidc !== undefined) {
      if (parsed.data.oidc === null) {
        next.oidc = null;
      } else {
        const issuer = assertUrlShape(parsed.data.oidc.issuer);
        if (issuer.protocol !== "https:"
          && process.env.PULSE_ALLOW_LOCAL_SINKS !== "true") {
          throw badRequest("The OIDC issuer must be an https URL");
        }
        const secret = parsed.data.oidc.clientSecret;
        next.oidc = {
          issuer: parsed.data.oidc.issuer.replace(/\/+$/, ""),
          clientId: parsed.data.oidc.clientId,
          clientSecretEnc: secret && secret !== "••••••••"
            ? encryptSsoSecret(secret)
            : stored.oidc?.clientSecretEnc || null,
          label: parsed.data.oidc.label || "Single sign-on",
          allowedDomain: parsed.data.oidc.allowedDomain?.toLowerCase() || null,
        };
      }
    }
    if (parsed.data.saml !== undefined) {
      if (parsed.data.saml === null) {
        next.saml = null;
      } else {
        assertUrlShape(parsed.data.saml.idpSsoUrl);
        next.saml = {
          idpEntityId: parsed.data.saml.idpEntityId,
          idpSsoUrl: parsed.data.saml.idpSsoUrl,
          idpCertificate: parsed.data.saml.idpCertificate,
          spEntityId: parsed.data.saml.spEntityId || null,
          label: parsed.data.saml.label || "SAML single sign-on",
        };
      }
    }
    await saveStoredSsoConfig(next);
    await audit(user, "settings.sso", null, {
      oidc: Boolean(next.oidc), saml: Boolean(next.saml),
    });
    return NextResponse.json(await publicSsoConfig());
  } catch (error) { return errorResponse(error); }
}
