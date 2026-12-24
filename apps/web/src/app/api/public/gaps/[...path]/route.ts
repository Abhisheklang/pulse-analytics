import { NextResponse } from "next/server";
import { getAuthUser } from "@/server/auth";
import { ApiError, errorResponse, readJson } from "@/server/errors";
import { clientIp, CORS_HEADERS } from "@/server/ingestion";
import { handlePublicGapRoute } from "@/server/gaps";

// Tracker-facing gap endpoints: flag evaluation and remote config, group
// identify, counters, CAPTCHA challenge and validation, and AI ingest
// (API key required). Simple per-address rate limit; bodies are capped
// by readJson.
const hits = new Map<string, { count: number; resetAt: number }>();
function rateLimit(req: Request) {
  // Only the trusted-proxy configuration decides the address; a raw
  // x-forwarded-for header is caller-controlled and rotating it must not
  // mint a fresh bucket.
  const key = clientIp(req);
  const now = Date.now();
  const entry = hits.get(key);
  if (!entry || entry.resetAt < now) {
    hits.set(key, { count: 1, resetAt: now + 60000 });
    if (hits.size > 10000) hits.clear();
    return;
  }
  entry.count += 1;
  if (entry.count > 600) throw new ApiError(429, "rate-limited", "Too many requests. Slow down.");
}

const handler = (method: string) => async (
  req: Request, ctx: { params: Promise<Record<string, string | string[]>> },
) => {
  try {
    rateLimit(req);
    const params = await ctx.params;
    const result = await handlePublicGapRoute({
      method,
      path: (Array.isArray(params.path) ? params.path : String(params.path || "").split("/")).filter(Boolean),
      body: method === "GET" ? {} : await readJson(req),
      query: new URL(req.url).searchParams,
      origin: req.headers.get("origin"),
      apiUser: await getAuthUser(req),
    });
    return NextResponse.json(result ?? { ok: true }, { headers: CORS_HEADERS });
  } catch (error) {
    const res = errorResponse(error);
    for (const [k, v] of Object.entries(CORS_HEADERS)) res.headers.set(k, v);
    return res;
  }
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}
export const GET = handler("GET");
export const POST = handler("POST");
