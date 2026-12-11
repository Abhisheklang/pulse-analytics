import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { audit } from "@/server/wave5";
import { badRequest, errorResponse, notFound, readJson } from "@/server/errors";
type Ctx = { params: Promise<{ keyId: string }> };
export async function DELETE(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req, { sessionOnly: true });
    const { keyId } = await ctx.params;
    const key = await prisma.apiKey.findFirst({ where: { id: keyId, userId: user.id } });
    if (!key) throw notFound("API key not found");
    await prisma.apiKey.delete({ where: { id: key.id } });
    await audit(user, "api-key.revoke", null, { name: key.name });
    return NextResponse.json({ ok: true });
  } catch (error) { return errorResponse(error); }
}

// Scope can be changed without issuing a new key, so a key that was
// created with write access can be narrowed in place. Session only, like
// every key-management surface: a key cannot widen itself.
export async function PATCH(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req, { sessionOnly: true });
    const { keyId } = await ctx.params;
    const parsed = z.object({ scope: z.enum(["read", "write"]) })
      .safeParse(await readJson(req));
    if (!parsed.success) throw badRequest("Choose read-only or read and write");
    const key = await prisma.apiKey.findFirst({ where: { id: keyId, userId: user.id } });
    if (!key) throw notFound("API key not found");
    const updated = await prisma.apiKey.update({
      where: { id: key.id }, data: { scope: parsed.data.scope },
    });
    await audit(user, "api-key.scope", null, {
      name: key.name, from: key.scope, to: updated.scope,
    });
    return NextResponse.json({
      id: updated.id, name: updated.name, scope: updated.scope,
      maskedKey: `${updated.keyPrefix}...`,
      lastUsedAt: updated.lastUsedAt?.toISOString() || null,
      createdAt: updated.createdAt.toISOString(),
    });
  } catch (error) { return errorResponse(error); }
}
