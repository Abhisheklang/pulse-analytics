import { ApiError } from "@/server/errors";
import { audit } from "@/server/wave5";
import {
  OAUTH_STATE_COOKIE, exchangeGoogleCode, googleConfig,
  googleSigninRedirectUri, readOAuthState, verifyGoogleIdToken,
} from "@/server/google";
import {
  finishSignInRedirect, loginErrorRedirect, userForVerifiedEmail,
} from "@/server/sso";

// Google sign-in callback. The verified email must match an existing
// Pulse username; no account is created and there is no public signup.
// Failures land back on the login screen with the reason.
export async function GET(req: Request) {
  try {
    const config = googleConfig();
    if (!config.signinEnabled) {
      throw new ApiError(503, "config-required", "Google sign-in is not enabled on this install");
    }
    const query = new URL(req.url).searchParams;
    if (query.get("error")) {
      throw new ApiError(400, "bad-request", "Google sign-in was cancelled.");
    }
    const state = await readOAuthState(req, query.get("state"), "google-signin");
    const code = query.get("code") || "";
    if (!code) throw new ApiError(400, "bad-request", "Google did not return an authorization code.");
    const tokens = await exchangeGoogleCode({
      code, clientId: config.clientId, clientSecret: config.clientSecret,
      redirectUri: googleSigninRedirectUri(req), codeVerifier: state.codeVerifier,
    });
    if (!tokens.idToken) {
      throw new ApiError(401, "unauthorized", "Google sign-in could not be verified");
    }
    const identity = await verifyGoogleIdToken(tokens.idToken, config.clientId, state.nonce);
    if (!identity.emailVerified) {
      throw new ApiError(401, "unauthorized",
        "Google has not verified that email address, so it cannot sign in to Pulse.");
    }
    if (config.signinAllowedDomain
      && identity.hostedDomain !== config.signinAllowedDomain
      && !identity.email.endsWith(`@${config.signinAllowedDomain}`)) {
      throw new ApiError(403, "forbidden",
        "That Google account is outside the domain allowed to sign in here.");
    }
    const user = await userForVerifiedEmail(identity.email, null);
    await audit(user, "auth.google-signin", null, {});
    const res = await finishSignInRedirect(req, user);
    res.cookies.set(OAUTH_STATE_COOKIE, "", { path: "/", maxAge: 0 });
    return res;
  } catch (error) {
    return loginErrorRedirect(req,
      error instanceof Error ? error.message : "Google sign-in failed");
  }
}
