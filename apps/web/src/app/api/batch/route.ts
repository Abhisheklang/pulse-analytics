
import { NextResponse } from "next/server";
import { CORS_HEADERS, handleSend } from "@/server/ingestion";
import { ApiError, badRequest, errorResponse, readJson } from "@/server/errors";
export async function OPTIONS() { return new NextResponse(null, { status: 204, headers: CORS_HEADERS }); }
export async function POST(req: Request) {
  try {
    const body = await readJson(req);
    const items = Array.isArray(body) ? body : body.items;
    if (!Array.isArray(items)) throw badRequest("Expected an array of payloads");
    if (items.length > 100) throw new ApiError(413, "payload-too-large", "Batch is too large");
    const results = [];
    for (const item of items) {
      try { results.push({ ok: true, ...(await handleSend(req, item)) }); }
      catch (error) { results.push({ ok: false, error: error instanceof Error ? error.message : "Failed" }); }
    }
    return NextResponse.json(results, { headers: CORS_HEADERS });
  } catch (error) { return errorResponse(error); }
}
