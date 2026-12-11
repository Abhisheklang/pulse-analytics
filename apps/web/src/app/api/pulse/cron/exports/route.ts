import { NextResponse } from "next/server";
import { errorResponse } from "@/server/errors";
import { assertCronCaller } from "@/server/pulse";
import { runDueExports } from "@/server/wave5";

// Runs export jobs whose schedule has come due.
export async function POST(req: Request) {
  try {
    await assertCronCaller(req);
    return NextResponse.json(await runDueExports());
  } catch (error) { return errorResponse(error); }
}
