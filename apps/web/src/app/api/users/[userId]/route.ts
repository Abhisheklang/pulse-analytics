import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { hashPassword, requireUser } from "@/server/auth";
import { adminCount, adminUserShape, userCounts, USER_ROLES } from "@/server/admin";
import { audit } from "@/server/wave5";
import { ApiError, badRequest, errorResponse, forbidden, notFound, readJson } from "@/server/errors";

type Ctx = { params: Promise<{ userId: string }> };

async function target(userId: string) {
  const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null } });
  if (!user) throw notFound("User not found");
  return user;
}

export async function GET(req: Request, ctx: Ctx) {
  try {
    const caller = await requireUser(req, { sessionOnly: true });
    const { userId } = await ctx.params;
    if (caller.role !== "admin" && caller.id !== userId) throw forbidden("This area is for admins");
    const user = await target(userId);
    const counts = await userCounts([user.id]);
    return NextResponse.json(adminUserShape(user, counts.get(user.id)));
  } catch (error) { return errorResponse(error); }
}

// Admins can edit anyone. A user editing themselves can only change their
// display name and logo, never their role or password through this route.
export async function POST(req: Request, ctx: Ctx) {
  try {
    const caller = await requireUser(req, { sessionOnly: true });
    const { userId } = await ctx.params;
    const isAdmin = caller.role === "admin";
    if (!isAdmin && caller.id !== userId) throw forbidden("This area is for admins");
    const user = await target(userId);
    const body = z.object({
      username: z.string().trim().toLowerCase().min(2).max(64)
        .regex(/^[a-z0-9][a-z0-9._-]*$/).optional(),
      password: z.string().min(8).max(200).optional(),
      role: z.enum(USER_ROLES).optional(),
      displayName: z.string().trim().max(100).nullable().optional(),
      logoUrl: z.string().trim().max(500).nullable().optional(),
      language: z.enum(["en", "hi", "es", "fr", "de", "pt", "ja"]).nullable().optional(),
    }).safeParse(await readJson(req));
    if (!body.success) throw badRequest("Check the user details. Passwords need at least 8 characters.");
    const data: Record<string, unknown> = {};
    if (body.data.displayName !== undefined) data.displayName = body.data.displayName || null;
    if (body.data.logoUrl !== undefined) data.logoUrl = body.data.logoUrl || null;
    if (body.data.language !== undefined) data.language = body.data.language;
    if (isAdmin) {
      if (body.data.username && body.data.username !== user.username) {
        const clash = await prisma.user.findUnique({ where: { username: body.data.username } });
        if (clash) throw new ApiError(409, "conflict", "That username is already taken");
        data.username = body.data.username;
      }
      if (body.data.password) data.passwordHash = hashPassword(body.data.password);
      if (body.data.role && body.data.role !== user.role) {
        if (user.role === "admin" && body.data.role !== "admin" && await adminCount() <= 1) {
          throw badRequest("This is the last admin account. Make another user an admin first.");
        }
        data.role = body.data.role;
      }
    } else if (body.data.role || body.data.password || body.data.username) {
      throw forbidden("Only an admin can change usernames, roles and passwords here");
    }
    const updated = await prisma.user.update({ where: { id: user.id }, data });
    await audit(caller, "user.update", null, {
      username: updated.username,
      fields: Object.keys(data).filter((key) => key !== "passwordHash").join(","),
      passwordReset: Boolean(data.passwordHash),
    });
    const counts = await userCounts([updated.id]);
    return NextResponse.json(adminUserShape(updated, counts.get(updated.id)));
  } catch (error) { return errorResponse(error); }
}

export async function DELETE(req: Request, ctx: Ctx) {
  try {
    const caller = await requireUser(req, { sessionOnly: true });
    if (caller.role !== "admin") throw forbidden("This area is for admins");
    const { userId } = await ctx.params;
    if (caller.id === userId) throw badRequest("You cannot delete your own account");
    const user = await target(userId);
    if (user.role === "admin" && await adminCount() <= 1) {
      throw badRequest("This is the last admin account and cannot be deleted");
    }
    await prisma.$transaction([
      prisma.apiKey.deleteMany({ where: { userId: user.id } }),
      prisma.twoFactorAuth.deleteMany({ where: { userId: user.id } }),
      prisma.twoFactorBackupCode.deleteMany({ where: { userId: user.id } }),
      prisma.user.update({ where: { id: user.id }, data: { deletedAt: new Date() } }),
    ]);
    await audit(caller, "user.delete", null, { username: user.username });
    return NextResponse.json({ ok: true });
  } catch (error) { return errorResponse(error); }
}
