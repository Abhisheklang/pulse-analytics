import { NextResponse } from "next/server";
import { getWebsiteForUser, requireUser } from "@/server/auth";
import { ApiError, errorResponse } from "@/server/errors";
import {
  GOOGLE_SCOPES, OAUTH_STATE_COOKIE, buildGoogleAuthUrl, googleRedirectUri,
  makePkce, oauthStateCookieOptions, randomToken, requireGoogleConfig,
  signOAuthState,
} from "@/server/google";

// Starts the Google connect flow for one website. Only a signed-in user
// who can update that website may connect an account to it. State, nonce
// and the PKCE verifier ride in a signed httpOnly cookie; the callback
// checks the returned state against it.
export async function GET(req: Request) {
  try {
    const config = requireGoogleConfig();
    const user = await requireUser(req, { sessionOnly: true });
    const websiteId = new URL(req.url).searchParams.get("websiteId") || "";
    const website = websiteId
      ? await getWebsiteForUser(user, websiteId, true) : null;
    if (!website) throw new ApiError(404, "not-found", "Website not found");
    const { codeVerifier, codeChallenge } = makePkce();
    const state = randomToken();
    const nonce = randomToken();
    const cookie = await signOAuthState({
      purpose: "google-connect", state, nonce, codeVerifier,
      websiteId, userId: user.id,
    });
    const res = NextResponse.redirect(buildGoogleAuthUrl({
      clientId: config.clientId,
      redirectUri: googleRedirectUri(req),
      state, nonce, codeChallenge, scopes: GOOGLE_SCOPES,
    }));
    res.cookies.set(OAUTH_STATE_COOKIE, cookie, oauthStateCookieOptions());
    return res;
  } catch (error) { return errorResponse(error); }
}
