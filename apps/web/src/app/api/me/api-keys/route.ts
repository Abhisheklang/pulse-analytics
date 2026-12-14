import { createHash, randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { audit } from "@/server/wave5";
import { ApiError, badRequest, errorResponse, readJson } from "@/server/errors";

function shape(key: {
  id: string; name: string; scope: string; keyPrefix: string;
  lastUsedAt: Date | null; createdAt: Date;
}) {
  return {
    id: key.id, name: key.name,
    scope: key.scope === "read" ? "read" : "write",
    maskedKey: `${key.keyPrefix}...`,
    lastUsedAt: key.lastUsedAt?.toISOString() || null,
    createdAt: key.createdAt.toISOString(),
  };
}

export async function GET(req: Request) {
  try {
    const user = await requireUser(req, { sessionOnly: true });
    const keys = await prisma.apiKey.findMany({
      take: 1000,
      where: { userId: user.id }, orderBy: { createdAt: "asc" },
    });
    return NextResponse.json(keys.map(shape));
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(req, { sessionOnly: true });
    if (user.role === "view-only") {
      throw new ApiError(403, "forbidden", "View-only accounts cannot create API keys");
    }
    const body = z.object({
      name: z.string().trim().min(1).max(80),
      scope: z.enum(["read", "write"]).default("read"),
    }).safeParse(await readJson(req));
    if (!body.success) throw badRequest("Give the key a name and choose read-only or read and write");
    const count = await prisma.apiKey.count({ where: { userId: user.id } });
    if (count >= 20) throw badRequest("You already have 20 keys. Revoke one you no longer use first.");
    const plain = `pulse_${randomBytes(24).toString("hex")}`;
    const key = await prisma.apiKey.create({
      data: {
        userId: user.id, name: body.data.name, scope: body.data.scope,
        keyHash: createHash("sha256").update(plain).digest("hex"),
        keyPrefix: plain.slice(0, 14),
      },
    });
    await audit(user, "api-key.create", null, { name: key.name, scope: key.scope });
    // The plain key is shown once, here. Only its hash is stored.
    return NextResponse.json({ ...shape(key), key: plain }, { status: 201 });
  } catch (error) { return errorResponse(error); }
}
