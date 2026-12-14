import { NextResponse } from "next/server";
import { ApiError, errorResponse } from "@/server/errors";
import {
  OAUTH_STATE_COOKIE, makePkce, oauthStateCookieOptions, randomToken,
  signOAuthState,
} from "@/server/google";
import { buildOidcAuthUrl, discoverOidc, effectiveSsoConfig, oidcRedirectUri } from "@/server/sso";

// OIDC sign-in start: discovery, then the authorization redirect with
// PKCE, state and nonce in the signed state cookie.
export async function GET(req: Request) {
  try {
    const { oidc } = await effectiveSsoConfig();
    if (!oidc) {
      throw new ApiError(503, "config-required",
        "OIDC single sign-on is not configured on this install. An admin adds the issuer and client in SSO settings or the OIDC environment variables.");
    }
    if (process.env.DISABLE_LOGIN) {
      throw new ApiError(403, "forbidden", "Login is disabled");
    }
    const discovery = await discoverOidc(oidc.issuer);
    const { codeVerifier, codeChallenge } = makePkce();
    const state = randomToken();
    const nonce = randomToken();
    const cookie = await signOAuthState({
      purpose: "oidc-signin", state, nonce, codeVerifier,
    });
    const res = NextResponse.redirect(buildOidcAuthUrl({
      discovery, clientId: oidc.clientId,
      redirectUri: oidcRedirectUri(req), state, nonce, codeChallenge,
    }));
    res.cookies.set(OAUTH_STATE_COOKIE, cookie, oauthStateCookieOptions());
    return res;
  } catch (error) { return errorResponse(error); }
}
