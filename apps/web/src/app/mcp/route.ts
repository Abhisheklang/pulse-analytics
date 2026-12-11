import { createHash } from "crypto";
import { PulseClient } from "@pulselytics/api-client";
import { createPulseMcpHttpHandler, silentLogger } from "@pulselytics/mcp";
import { prisma } from "@/server/db";

// MCP over HTTP, only when the operator switches it on. Callers present
// a personal API key; browser login tokens are not accepted here. Each
// tool call goes back through the API with that key, so the normal
// permission checks apply.
const handler = createPulseMcpHttpHandler({
  createClient: async (authInfo, ctx) => {
    const origin = ctx.requestInfo ? new URL(ctx.requestInfo.url).origin : "http://127.0.0.1:3000";
    return new PulseClient({ baseUrl: `${origin}/api`, apiKey: authInfo.token });
  },
  logger: silentLogger,
});

async function handle(req: Request) {
  if (process.env.MCP_ENABLED !== "1") {
    return new Response("Not found", { status: 404 });
  }
  const bearer = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const key = req.headers.get("x-pulse-api-key") || (bearer.startsWith("pulse_") ? bearer : "");
  if (!key) {
    return Response.json(
      { error: { message: "An API key is required", code: "unauthorized", status: 401 } },
      { status: 401 },
    );
  }
  const keyHash = createHash("sha256").update(key).digest("hex");
  const apiKey = await prisma.apiKey.findUnique({
    where: { keyHash }, include: { user: true },
  });
  if (!apiKey || apiKey.user.deletedAt) {
    return Response.json(
      { error: { message: "An API key is required", code: "unauthorized", status: 401 } },
      { status: 401 },
    );
  }
  return handler.fetch(req, {
    authInfo: {
      token: key,
      clientId: "pulse-web",
      scopes: [],
      extra: { userId: apiKey.userId },
    },
  });
}

export const GET = handle;
export const POST = handle;
export const DELETE = handle;
export async function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
      "access-control-allow-headers": "content-type, authorization, x-pulse-api-key, mcp-session-id, mcp-protocol-version",
    },
  });
}
