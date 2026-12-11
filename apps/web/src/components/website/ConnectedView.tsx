"use client";
import { useEffect, useState } from "react";
import { api, Website } from "@/lib/api";

// Screens that read from an outside account. Until that account is
// connected there is nothing to show, and the screen says so plainly
// instead of inventing numbers.
export function ConnectedView({ websiteId, kind }: {
  websiteId: string; kind: "searches" | "ads";
}) {
  const [website, setWebsite] = useState<Website | null>(null);
  useEffect(() => {
    api<Website>(`/api/websites/${websiteId}`).then(setWebsite).catch(() => undefined);
  }, [websiteId]);
  const searches = kind === "searches";
  return (
    <>
      <div className="page-header">
        <div>
          <h1>{searches ? "Searches" : "Ads"}</h1>
          <p>
            {searches
              ? "Queries that brought people here from search results."
              : "Ad spend and clicks next to the visits they produced."}
          </p>
        </div>
      </div>
      <section className="card empty" aria-label="Not connected">
        <h2 style={{ fontSize: 16, marginTop: 0 }}>
          {searches ? "Search Console is not connected" : "Google Ads is not connected"}
        </h2>
        <p className="muted" style={{ maxWidth: 560, margin: "0 auto" }}>
          {searches
            ? `Pulse has no Search Console connection for ${website?.domain || "this website"}, so there are no search queries to show. Connecting an account is a hosted-mode feature and is not available in this install. Referrers and campaign tags on the overview still show where visits came from.`
            : `Pulse has no Google Ads connection for ${website?.domain || "this website"}, so there is no spend or click data to show. Connecting an account is a hosted-mode feature and is not available in this install. Campaign tags on the UTM screen still show the visits your ads produced.`}
        </p>
      </section>
    </>
  );
}
