import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { requireAdminUser } from "@/server/auth";
import { adminUserShape, userCounts } from "@/server/admin";
import { errorResponse } from "@/server/errors";

export async function GET(req: Request) {
  try {
    await requireAdminUser(req);
    const query = new URL(req.url).searchParams;
    const search = (query.get("search") || "").trim().toLowerCase();
    const page = Math.max(1, Number(query.get("page") || 1) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(query.get("pageSize") || 50) || 50));
    const where = {
      deletedAt: null,
      ...(search ? {
        OR: [
          { username: { contains: search } },
          { displayName: { contains: search, mode: "insensitive" as const } },
        ],
      } : {}),
    };
    const [total, users] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where, orderBy: { createdAt: "asc" },
        skip: (page - 1) * pageSize, take: pageSize,
      }),
    ]);
    const counts = await userCounts(users.map((user) => user.id));
    const twoFactor = await prisma.twoFactorAuth.findMany({
      where: { userId: { in: users.map((user) => user.id) } },
      select: { userId: true, enabled: true },
    });
    const enabled = new Map(twoFactor.map((row) => [row.userId, row.enabled]));
    return NextResponse.json({
      data: users.map((user) => ({
        ...adminUserShape(user, counts.get(user.id)),
        twoFactorEnabled: Boolean(enabled.get(user.id)),
      })),
      total, page, pageSize,
    });
  } catch (error) { return errorResponse(error); }
}
