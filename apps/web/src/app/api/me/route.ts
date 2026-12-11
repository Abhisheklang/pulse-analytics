import { NextResponse } from "next/server";
import { publicUser, requireUser } from "@/server/auth";
import { twoFactorStatus } from "@/server/twofactor";
import { errorResponse } from "@/server/errors";
export async function GET(req: Request) {
  try {
    const user = await requireUser(req, { allowPasswordChange: true, allowSetup: true });
    const status = await twoFactorStatus(user);
    return NextResponse.json({
      ...publicUser(user),
      twoFactorSetupRequired: user.authScope === "setup" || (status.required && !status.enabled),
      twoFactorEnabled: status.enabled,
    });
  } catch (error) { return errorResponse(error); }
}
