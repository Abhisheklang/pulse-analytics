import { NextResponse } from "next/server";
import { errorResponse } from "@/server/errors";
import { assertCronCaller, evaluateAllAlerts } from "@/server/pulse";

export async function POST(req: Request) {
  try {
    await assertCronCaller(req);
    return NextResponse.json(await evaluateAllAlerts());
  } catch (error) { return errorResponse(error); }
}
