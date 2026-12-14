import { NextResponse } from "next/server";
import { ApiError, errorResponse } from "@/server/errors";
import {
  OAUTH_STATE_COOKIE, buildGoogleAuthUrl, googleConfig,
  googleSigninRedirectUri, makePkce, oauthStateCookieOptions, randomToken,
  signOAuthState,
} from "@/server/google";

// Google sign-in start. Env-gated by PULSE_GOOGLE_SIGNIN=true plus the
// Google client credentials. Identity scopes only; the analytics and
// ads scopes belong to the per-website connection, not to sign-in.
export async function GET(req: Request) {
  try {
    const config = googleConfig();
    if (!config.signinEnabled) {
      throw new ApiError(503, "config-required",
        "Google sign-in is not enabled on this install. Set PULSE_GOOGLE_SIGNIN=true with GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.");
    }
    if (process.env.DISABLE_LOGIN) {
      throw new ApiError(403, "forbidden", "Login is disabled");
    }
    const { codeVerifier, codeChallenge } = makePkce();
    const state = randomToken();
    const nonce = randomToken();
    const cookie = await signOAuthState({
      purpose: "google-signin", state, nonce, codeVerifier,
    });
    const res = NextResponse.redirect(buildGoogleAuthUrl({
      clientId: config.clientId,
      redirectUri: googleSigninRedirectUri(req),
      state, nonce, codeChallenge,
      scopes: ["openid", "email", "profile"],
    }));
    res.cookies.set(OAUTH_STATE_COOKIE, cookie, oauthStateCookieOptions());
    return res;
  } catch (error) { return errorResponse(error); }
}
