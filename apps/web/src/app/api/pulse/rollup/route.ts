import { NextResponse } from "next/server";
import { requireUser } from "@/server/auth";
import { errorResponse } from "@/server/errors";
import { rollup } from "@/server/pulse";

export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    return NextResponse.json(await rollup(user, new URL(req.url).searchParams));
  } catch (error) { return errorResponse(error); }
}
