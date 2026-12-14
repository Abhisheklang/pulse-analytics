import { NextResponse } from "next/server";
import { z } from "zod";
import { getWebsiteForUser, requireUser } from "@/server/auth";
import { ApiError, badRequest, errorResponse, readJson } from "@/server/errors";
import { audit } from "@/server/wave5";
import {
  decryptToken, deleteGoogleConnection, loadGoogleConnection,
} from "@/server/google";

// Disconnects Google from one website. The grant is revoked at Google
// on a best effort basis, then the stored tokens are deleted either
// way. Imported data stays until forget-import removes it.
export async function POST(req: Request) {
  try {
    const body = z.object({ websiteId: z.string().uuid() })
      .safeParse(await readJson(req));
    if (!body.success) throw badRequest("A website is required");
    const user = await requireUser(req, { sessionOnly: true });
    const website = await getWebsiteForUser(user, body.data.websiteId, true);
    if (!website) throw new ApiError(404, "not-found", "Website not found");
    const connection = await loadGoogleConnection(body.data.websiteId);
    let revoked = false;
    if (connection) {
      const token = connection.refreshTokenEnc
        ? safeDecrypt(connection.refreshTokenEnc)
        : safeDecrypt(connection.accessTokenEnc);
      if (token) {
        revoked = await fetch("https://oauth2.googleapis.com/revoke", {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ token }).toString(),
        }).then((res) => res.ok).catch(() => false);
      }
    }
    await deleteGoogleConnection(body.data.websiteId);
    await audit(user, "google.disconnect", body.data.websiteId, { revoked });
    return NextResponse.json({ disconnected: true, revoked });
  } catch (error) { return errorResponse(error); }
}

function safeDecrypt(value: string) {
  try { return decryptToken(value); } catch { return null; }
}
