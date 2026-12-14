import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthUser } from "@/server/auth";
import { ApiError, errorResponse, readJson } from "@/server/errors";
import { acceptInvite } from "@/server/invites";
import { clientIpFromHeaders, makeRateLimiter } from "@/server/batch-b";

// 20 accept attempts per address in 15 minutes.
const limiter = makeRateLimiter(20, 15 * 60 * 1000);

// Public with a token: accept an invitation. Signed-in users accept onto
// their account; everyone else picks a username and password here.
export async function POST(req: Request) {
  try {
    const key = clientIpFromHeaders(req.headers);
    if (!limiter.check(key)) {
      throw new ApiError(429, "rate-limited", "Too many attempts. Wait a few minutes and try again.");
    }
    const body = z.object({
      token: z.string().min(10).max(200),
      username: z.string().max(64).optional(),
      password: z.string().max(200).optional(),
    }).parse(await readJson(req));
    const sessionUser = await getAuthUser(req);
    const result = await acceptInvite({
      token: body.token,
      sessionUserId: sessionUser && !sessionUser.passwordChangeRequired
        ? sessionUser.id : null,
      username: body.username,
      password: body.password,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return errorResponse(new ApiError(400, "bad-request", "This invitation link is not valid"));
    }
    return errorResponse(error);
  }
}
