import { NextResponse } from "next/server";
// Telemetry is off. This stub exists so anything asking for it gets a plain
// answer, and nothing is collected or sent anywhere.
export async function GET() {
  return new NextResponse("// Pulse telemetry is off. Nothing is collected.\n", {
    headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-store" },
  });
}
