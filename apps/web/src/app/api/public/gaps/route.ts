import { NextResponse } from "next/server";
import { CORS_HEADERS } from "@/server/ingestion";

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}
export async function GET() {
  return NextResponse.json({
    endpoints: [
      "POST /api/public/gaps/flags/evaluate",
      "GET /api/public/gaps/flags/config?websiteId=...&subjectId=...",
      "POST /api/public/gaps/flags/config",
      "POST /api/public/gaps/flags/convert",
      "POST /api/public/gaps/groups/identify",
      "POST /api/public/gaps/counters",
      "POST /api/public/gaps/ai/ingest (API key)",
      "POST /api/public/gaps/captcha/challenge",
      "POST /api/public/gaps/captcha/validate",
      "POST /api/public/gaps/captcha/verify",
    ],
  }, { headers: CORS_HEADERS });
}
