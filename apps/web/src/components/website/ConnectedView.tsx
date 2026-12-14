"use client";
import { GoogleAdsPanel } from "./GoogleAdsPanel";
import { SearchConsolePanel } from "./SearchConsolePanel";

// Screens that read from a connected Google account. Both kinds render
// the real panels, which handle their own connect and credential setup
// states.
export function ConnectedView({ websiteId, kind }: {
  websiteId: string; kind: "searches" | "ads";
}) {
  return kind === "ads"
    ? <GoogleAdsPanel websiteId={websiteId} />
    : <SearchConsolePanel websiteId={websiteId} />;
}
