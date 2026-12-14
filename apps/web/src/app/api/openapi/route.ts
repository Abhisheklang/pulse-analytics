import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import spec from "@/server/openapi-spec.json";

// The spec only changes when a new build ships, so serialise, hash and
// compress it once at module load instead of on every request. Clients
// that send If-None-Match get a 304 with no body.
const body = JSON.stringify(spec);
const gzipped = gzipSync(body, { level: 9 });
const etag = `"${createHash("sha256").update(body).digest("hex").slice(0, 32)}"`;

export function GET(req: Request) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "cache-control": "public, max-age=3600, stale-while-revalidate=86400",
    etag,
    vary: "accept-encoding",
  };
  if (req.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers });
  }
  if ((req.headers.get("accept-encoding") || "").includes("gzip")) {
    return new Response(new Uint8Array(gzipped), {
      headers: { ...headers, "content-encoding": "gzip" },
    });
  }
  return new Response(body, { headers });
}
