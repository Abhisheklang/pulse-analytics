import { NextResponse } from "next/server";
import { getWebsiteForUser, requireUser } from "@/server/auth";
import { ApiError, errorResponse } from "@/server/errors";
import { audit } from "@/server/wave5";
import {
  OAUTH_STATE_COOKIE, encryptToken, exchangeGoogleCode, googleRedirectUri,
  loadGoogleConnection, publicOrigin, readOAuthState, requireGoogleConfig,
  saveGoogleConnection, verifyGoogleIdToken,
} from "@/server/google";

// Google sends the browser back here. The state must match the signed
// cookie Pulse set, the signed-in user must be the one who started the
// flow, and they must still be able to update the website. Tokens are
// encrypted at rest in AppSetting JSON; no token reaches the browser.
export async function GET(req: Request) {
  try {
    const config = requireGoogleConfig();
    const query = new URL(req.url).searchParams;
    if (query.get("error")) {
      throw new ApiError(400, "bad-request",
        "Google connection was cancelled or refused. Nothing was connected.");
    }
    const state = await readOAuthState(req, query.get("state"), "google-connect");
    const code = query.get("code") || "";
    if (!code || !state.websiteId) {
      throw new ApiError(400, "bad-request", "Google did not return an authorization code.");
    }
    const user = await requireUser(req, { sessionOnly: true });
    if (state.userId !== user.id) {
      throw new ApiError(403, "forbidden",
        "This Google connection was started by a different account. Start again from Pulse.");
    }
    const website = await getWebsiteForUser(user, state.websiteId, true);
    if (!website) throw new ApiError(404, "not-found", "Website not found");

    const tokens = await exchangeGoogleCode({
      code, clientId: config.clientId, clientSecret: config.clientSecret,
      redirectUri: googleRedirectUri(req), codeVerifier: state.codeVerifier,
    });
    let email: string | null = null;
    if (tokens.idToken) {
      const identity = await verifyGoogleIdToken(tokens.idToken, config.clientId, state.nonce);
      email = identity.emailVerified ? identity.email : null;
    }
    const previous = await loadGoogleConnection(state.websiteId);
    await saveGoogleConnection(state.websiteId, {
      accessTokenEnc: encryptToken(tokens.accessToken),
      // Google only returns a refresh token on consent. Keep the stored
      // one when a reconnect does not produce a new one.
      refreshTokenEnc: tokens.refreshToken
        ? encryptToken(tokens.refreshToken) : previous?.refreshTokenEnc || null,
      expiresAt: tokens.expiresAt,
      scope: tokens.scope,
      email,
      connectedBy: user.id,
      connectedAt: new Date().toISOString(),
      propertyId: previous?.propertyId || null,
      propertyName: previous?.propertyName || null,
      searchConsoleSite: previous?.searchConsoleSite || null,
    });
    await audit(user, "google.connect", state.websiteId, { email });
    const res = NextResponse.redirect(
      `${publicOrigin(req)}/websites/${state.websiteId}/import?google=connected`,
    );
    res.cookies.set(OAUTH_STATE_COOKIE, "", { path: "/", maxAge: 0 });
    return res;
  } catch (error) { return errorResponse(error); }
}
