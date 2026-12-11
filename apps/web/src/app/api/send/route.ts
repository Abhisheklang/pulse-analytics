
import { NextResponse } from "next/server";
import { CORS_HEADERS, handleSend } from "@/server/ingestion";
import { errorResponse, readJson } from "@/server/errors";
export async function OPTIONS() { return new NextResponse(null, { status: 204, headers: CORS_HEADERS }); }
export async function POST(req: Request) {
  try {
    const result = await handleSend(req, await readJson(req));
    return NextResponse.json(result, { headers: CORS_HEADERS });
  } catch (error) {
    const res = errorResponse(error);
    for (const [k, v] of Object.entries(CORS_HEADERS)) res.headers.set(k, v);
    return res;
  }
}
