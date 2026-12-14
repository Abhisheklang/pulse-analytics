import { NextResponse } from "next/server";
import { requireUser } from "@/server/auth";
import { errorResponse, readJson } from "@/server/errors";
import { getPinnedSites, setPinnedSites, togglePinnedSite } from "@/server/pinned-sites";

// Pins belong to the signed in person, never to a website, so these go
// through requireUser like the rest of /api/me. Read-only API keys can
// read pins but requireUser stops them writing.
export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    return NextResponse.json(await getPinnedSites(user));
  } catch (error) { return errorResponse(error); }
}

export async function PUT(req: Request) {
  try {
    const user = await requireUser(req);
    return NextResponse.json(await setPinnedSites(user, await readJson(req)));
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    return NextResponse.json(await togglePinnedSite(user, await readJson(req)));
  } catch (error) { return errorResponse(error); }
}
