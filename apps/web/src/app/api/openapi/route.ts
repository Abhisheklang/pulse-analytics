import { NextResponse } from "next/server";
import spec from "@/server/openapi-spec.json";

export function GET() {
  return NextResponse.json(spec, {
    headers: { "cache-control": "public, max-age=3600" },
  });
}
