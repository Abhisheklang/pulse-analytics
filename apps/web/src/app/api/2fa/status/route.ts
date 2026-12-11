import { NextResponse } from "next/server";
import { requireUser } from "@/server/auth";
import { twoFactorStatus } from "@/server/twofactor";
import { errorResponse } from "@/server/errors";
export async function GET(req: Request) {
  try {
    const user = await requireUser(req, { sessionOnly: true, allowSetup: true, allowPasswordChange: true });
    return NextResponse.json(await twoFactorStatus(user));
  } catch (error) { return errorResponse(error); }
}
