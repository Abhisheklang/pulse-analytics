import { NextResponse } from "next/server";
export class ApiError extends Error {
  status: number; code: string; headers?: Record<string,string>;
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code; }
}
export const badRequest = (m = "Bad request") => new ApiError(400, "bad-request", m);
export const unauthorized = (m = "Unauthorized") => new ApiError(401, "unauthorized", m);
export const forbidden = (m = "Forbidden") => new ApiError(403, "forbidden", m);
export const notFound = (m = "Not found") => new ApiError(404, "not-found", m);
export function errorResponse(error: unknown) {
  if (error instanceof ApiError) {
    return NextResponse.json({ error: { message: error.message, code: error.code, status: error.status } }, { status: error.status, headers: error.headers });
  }
  console.error(error);
  return NextResponse.json({ error: { message: "Something went wrong", code: "server-error", status: 500 } }, { status: 500 });
}

// Bodies are capped while streaming, not after a full read, so an
// oversized payload is refused without buffering it whole.
export async function readJson(req: Request) {
  const declared = Number(req.headers.get("content-length") || 0);
  if (declared > 1_000_000) throw new ApiError(413, "payload-too-large", "Payload too large");
  let text = "";
  if (req.body) {
    const reader = req.body.getReader();
    const decoder = new TextDecoder();
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 1_000_000) {
        await reader.cancel().catch(() => undefined);
        throw new ApiError(413, "payload-too-large", "Payload too large");
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } else {
    text = await req.text();
    if (text.length > 1_000_000) throw new ApiError(413, "payload-too-large", "Payload too large");
  }
  try { return text ? JSON.parse(text) : {}; } catch { throw badRequest("Invalid JSON"); }
}
