import { NextResponse } from "next/server";
import { errorResponse } from "@/server/errors";
import { assertCronCaller, sendDueReports } from "@/server/pulse";

export async function POST(req: Request) {
  try {
    await assertCronCaller(req);
    return NextResponse.json(await sendDueReports());
  } catch (error) { return errorResponse(error); }
}
