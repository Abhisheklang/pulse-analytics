import { NextResponse } from "next/server";
import { getWebsiteForUser, requireUser } from "@/server/auth";
import { ApiError, errorResponse } from "@/server/errors";
import {
  googleAccessToken, listGa4Properties, listSearchConsoleSites,
} from "@/server/google";

// Lists what the connected Google account can see: GA4 properties and
// Search Console sites. Read-only, update access required because it
// uses the stored connection.
export async function GET(req: Request) {
  try {
    const user = await requireUser(req, { sessionOnly: true });
    const websiteId = new URL(req.url).searchParams.get("websiteId") || "";
    const website = await getWebsiteForUser(user, websiteId, true);
    if (!website) throw new ApiError(404, "not-found", "Website not found");
    const { token } = await googleAccessToken(websiteId);
    const [properties, sites] = await Promise.all([
      listGa4Properties(token).catch((error) => ({ error: String(error?.message || error) })),
      listSearchConsoleSites(token).catch((error) => ({ error: String(error?.message || error) })),
    ]);
    return NextResponse.json({
      properties: Array.isArray(properties) ? properties : [],
      propertiesError: Array.isArray(properties) ? null : properties.error,
      sites: Array.isArray(sites) ? sites : [],
      sitesError: Array.isArray(sites) ? null : sites.error,
    });
  } catch (error) { return errorResponse(error); }
}
