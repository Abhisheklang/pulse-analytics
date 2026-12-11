import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { hashPassword, requireAdminUser } from "@/server/auth";
import { adminUserShape, USER_ROLES } from "@/server/admin";
import { audit } from "@/server/wave5";
import { ApiError, badRequest, errorResponse, readJson } from "@/server/errors";

export async function POST(req: Request) {
  try {
    const admin = await requireAdminUser(req);
    const body = z.object({
      username: z.string().trim().toLowerCase().min(2).max(64)
        .regex(/^[a-z0-9][a-z0-9._-]*$/, "username"),
      password: z.string().min(8).max(200),
      role: z.enum(USER_ROLES).default("user"),
      displayName: z.string().trim().max(100).nullable().optional(),
    }).safeParse(await readJson(req));
    if (!body.success) {
      throw badRequest("Check the username (letters, numbers, dots, dashes), a password of at least 8 characters, and the role");
    }
    const existing = await prisma.user.findUnique({ where: { username: body.data.username } });
    if (existing) throw new ApiError(409, "conflict", "That username is already taken");
    const user = await prisma.user.create({
      data: {
        username: body.data.username,
        passwordHash: hashPassword(body.data.password),
        role: body.data.role,
        displayName: body.data.displayName || null,
      },
    });
    await audit(admin, "user.create", null, { username: user.username, role: user.role });
    return NextResponse.json(adminUserShape(user), { status: 201 });
  } catch (error) { return errorResponse(error); }
}
