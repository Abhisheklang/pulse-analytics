import { NextResponse } from "next/server";
import { z } from "zod";
import { badRequest, errorResponse, readJson } from "@/server/errors";
import { audit, requireAdmin, sendEmail } from "@/server/pulse";

export async function POST(req: Request) {
  try {
    const user = await requireAdmin(req);
    const body = z.object({ to: z.string().trim().max(255) }).safeParse(await readJson(req));
    if (!body.success || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(body.data.to)) {
      throw badRequest("Add the address the test should go to");
    }
    await sendEmail(body.data.to, "Pulse test email",
      "This is a test from Pulse. Mail delivery is working.");
    await audit(user, "settings.test-email", null, { to: body.data.to });
    return NextResponse.json({ ok: true, to: body.data.to });
  } catch (error) {
    if (error instanceof Error && !(error as { status?: number }).status) {
      return NextResponse.json(
        { error: { message: error.message, code: "bad-request", status: 400 } },
        { status: 400 });
    }
    return errorResponse(error);
  }
}
