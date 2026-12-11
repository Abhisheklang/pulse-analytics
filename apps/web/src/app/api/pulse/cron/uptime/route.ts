import { NextResponse } from "next/server";
import { errorResponse } from "@/server/errors";
import { assertCronCaller, probeDueMonitors } from "@/server/pulse";

export async function POST(req: Request) {
  try {
    await assertCronCaller(req);
    return NextResponse.json(await probeDueMonitors());
  } catch (error) { return errorResponse(error); }
}
