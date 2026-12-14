import { ApiError } from "@/server/errors";
import { audit } from "@/server/wave5";
import { OAUTH_STATE_COOKIE, readOAuthState } from "@/server/google";
import {
  discoverOidc, effectiveSsoConfig, emailFromClaims, exchangeOidcCode,
  finishSignInRedirect, loginErrorRedirect, oidcRedirectUri,
  userForVerifiedEmail, verifyOidcIdToken,
} from "@/server/sso";

// OIDC callback: state check, code exchange with the PKCE verifier, ID
// token signature, issuer, audience and nonce checks, then the verified
// email is matched to an existing Pulse username. No account creation.
export async function GET(req: Request) {
  try {
    const { oidc } = await effectiveSsoConfig();
    if (!oidc) {
      throw new ApiError(503, "config-required", "OIDC single sign-on is not configured on this install");
    }
    const query = new URL(req.url).searchParams;
    if (query.get("error")) {
      throw new ApiError(400, "bad-request", "Single sign-on was cancelled at the identity provider.");
    }
    const state = await readOAuthState(req, query.get("state"), "oidc-signin");
    const code = query.get("code") || "";
    if (!code) {
      throw new ApiError(400, "bad-request", "The identity provider did not return an authorization code.");
    }
    const discovery = await discoverOidc(oidc.issuer);
    const tokens = await exchangeOidcCode({
      discovery, clientId: oidc.clientId, clientSecret: oidc.clientSecret,
      code, redirectUri: oidcRedirectUri(req), codeVerifier: state.codeVerifier,
    });
    const claims = await verifyOidcIdToken({
      discovery, idToken: tokens.idToken, clientId: oidc.clientId, nonce: state.nonce,
    });
    let { email, verified } = emailFromClaims(claims);
    if ((!email || !verified) && discovery.userinfoEndpoint && tokens.accessToken) {
      // Some providers only return the email from userinfo. The subject
      // must match the ID token before those claims are trusted.
      const { assertPublicUrl } = await import("@/server/netguard");
      await assertPublicUrl(discovery.userinfoEndpoint);
      const res = await fetch(discovery.userinfoEndpoint, {
        headers: { authorization: `Bearer ${tokens.accessToken}` },
        redirect: "error",
      });
      if (res.ok) {
        const info = await res.json() as Record<string, unknown>;
        if (info.sub === claims.sub) ({ email, verified } = emailFromClaims(info));
      }
    }
    if (!verified) {
      throw new ApiError(401, "unauthorized",
        "The identity provider has not verified that email address, so it cannot sign in to Pulse.");
    }
    const user = await userForVerifiedEmail(email, oidc.allowedDomain);
    await audit(user, "auth.oidc-signin", null, { issuer: oidc.issuer });
    const res = await finishSignInRedirect(req, user);
    res.cookies.set(OAUTH_STATE_COOKIE, "", { path: "/", maxAge: 0 });
    return res;
  } catch (error) {
    return loginErrorRedirect(req,
      error instanceof Error ? error.message : "Single sign-on failed");
  }
}
