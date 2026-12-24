import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/server/auth";
import { ApiError, errorResponse, readJson } from "@/server/errors";
import { createInvite, listInvites } from "@/server/invites";
import { INVITE_ROLES } from "@/server/batch-b";

// List invitations for a team (?teamId=) or a website (?websiteId=).
// Managers and owners only, checked in the invite service.
export async function GET(req: Request) {
  try {
    const user = await requireUser(req, { sessionOnly: true });
    const url = new URL(req.url);
    return NextResponse.json(await listInvites(user, {
      teamId: url.searchParams.get("teamId"),
      websiteId: url.searchParams.get("websiteId"),
    }));
  } catch (error) { return errorResponse(error); }
}

// Send an email invitation. Role is a team role, or "guest" with a
// websiteId for website-scoped view access.
export async function POST(req: Request) {
  try {
    const user = await requireUser(req, { sessionOnly: true });
    const body = z.object({
      email: z.string().trim().min(3).max(255),
      role: z.enum(INVITE_ROLES),
      teamId: z.string().uuid().nullable().optional(),
      websiteId: z.string().uuid().nullable().optional(),
      expiresInDays: z.number().int().min(1).max(30).optional(),
      language: z.enum(["en", "hi", "es", "fr", "de", "pt", "ja"]).nullable().optional(),
    }).parse(await readJson(req));
    const result = await createInvite(user, {
      ...body,
      origin: new URL(req.url).origin,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return errorResponse(new ApiError(400, "bad-request", "Check the email address and role"));
    }
    return errorResponse(error);
  }
}
