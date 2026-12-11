import { NextResponse } from "next/server";

// Flags discovery for the hosting platform: which optional surfaces this
// install has switched on. No secrets, no per-user data.
export function GET() {
  const extra = (process.env.FEATURE_FLAGS || "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  const flags: Record<string, boolean> = {
    mcp: process.env.MCP_ENABLED === "1",
    searchConsole: false,
    googleAds: false,
  };
  for (const name of extra) flags[name] = true;
  return NextResponse.json({ flags });
}
