import { NextResponse } from "next/server";
import { requireUser } from "@/server/auth";
import { errorResponse } from "@/server/errors";
import { compareWebsites } from "@/server/batch2";

export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    return NextResponse.json(
      await compareWebsites(user, new URL(req.url).searchParams));
  } catch (error) { return errorResponse(error); }
}
