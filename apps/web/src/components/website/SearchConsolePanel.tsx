"use client";
import { translate as pulseT, translateOptions as pulseOptions } from "../../i18n";
import { useCallback, useEffect, useState } from "react";
import { CustomSelect } from "@pulse/ui";
import { api, formatNumber } from "@/lib/api";

// Search Console panel: queries and pages with clicks, impressions,
// click-through rate and average position, read live from Google over
// the website connection. Setup states name the missing credential or
// connection step and link to where it is done.

type Row = {
  query: string | null; page: string | null;
  clicks: number; impressions: number; ctr: number; position: number;
};

type Data = {
  configured: boolean; connected: boolean; siteUrl: string | null;
  sites?: { siteUrl: string; permissionLevel: string }[];
  queries: Row[]; pages: Row[];
  totals: { clicks: number; impressions: number; ctr: number; position: number } | null;
  message?: string; startDate?: string; endDate?: string;
};

const RANGES = [
  { value: "7", label: "Last 7 days" },
  { value: "28", label: "Last 28 days" },
  { value: "90", label: "Last 90 days" },
  { value: "365", label: "Last year" },
];

export function SearchConsolePanel({ websiteId }: { websiteId: string }) {
  const [days, setDays] = useState("28");
  const [siteUrl, setSiteUrl] = useState("");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ days });
      if (siteUrl) params.set("siteUrl", siteUrl);
      const next = await api<Data>(
        `/api/websites/${websiteId}/search-console?${params.toString()}`,
      );
      setData(next);
      setError("");
      if (!siteUrl && next.siteUrl) setSiteUrl(next.siteUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load Search Console data"));
    }
  }, [websiteId, days, siteUrl]);

  useEffect(() => { load(); }, [load]);

  const chooseSite = async (value: string) => {
    setSiteUrl(value);
    await api("/api/google/status", {
      method: "PUT",
      body: JSON.stringify({ websiteId, searchConsoleSite: value }),
    }).catch((err) => setError(
      pulseT("Search Console site choice could not be saved: {0}", [err instanceof Error ? err.message : "the server did not answer"])));
  };

  const table = (title: string, rows: Row[], key: "query" | "page") => (
    <section className="card" aria-label={title}>
      <h3 style={{ fontSize: 15, marginTop: 0 }}>{title}</h3>
      {rows.length ? (
        <div className="table-wrap">
          <table className="data-table" style={{ minWidth: 0 }}>
            <thead>
              <tr>
                <th>{key === "query" ? pulseT("Query") : pulseT("Page")}</th>
                <th className="num"> {pulseT("Clicks")} </th>
                <th className="num"> {pulseT("Impressions")} </th>
                <th className="num"> {pulseT("CTR")} </th>
                <th className="num"> {pulseT("Position")} </th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 25).map((row, index) => (
                <tr key={`${row[key]}-${index}`}>
                  <td style={{ wordBreak: "break-word" }}>{row[key] || "-"}</td>
                  <td className="num">{formatNumber(row.clicks)}</td>
                  <td className="num">{formatNumber(row.impressions)}</td>
                  <td className="num">{(row.ctr * 100).toFixed(1)}%</td>
                  <td className="num">{row.position ? row.position.toFixed(1) : "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <div className="empty"> {pulseT("No rows in this range.")} </div>}
    </section>
  );

  return (
    <section aria-label={pulseT("Search Console")} style={{ marginTop: 16 }}>
      <div style={{
        display: "flex", justifyContent: "space-between", gap: 12,
        flexWrap: "wrap", alignItems: "center",
      }}>
        <h2 style={{ fontSize: 17, margin: "0 0 4px" }}> {pulseT("Search Console")} </h2>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {data?.sites && data.sites.length > 1 && (
            <CustomSelect label={pulseT("Search Console site")} value={siteUrl}
              options={data.sites.map((site) => ({
                value: site.siteUrl, label: site.siteUrl,
              }))}
              onChange={chooseSite} minWidth={240} />
          )}
          <CustomSelect label={pulseT("Period")} value={days} options={pulseOptions(RANGES)}
            onChange={setDays} minWidth={150} align="right" />
        </div>
      </div>
      {error && <p className="error-text" role="alert">{error}</p>}
      {!data && !error && <div className="card empty"> {pulseT("Reading Search Console")} </div>}
      {data && data.message && (
        <section className="card" aria-label={pulseT("Search Console setup")}>
          <p className="muted small" style={{ marginTop: 0 }}>{data.message}</p>
          {data.configured && !data.connected && (
            <a className="btn primary" href={`/websites/${websiteId}/import`}>
               {pulseT("Connect Google")}
</a>
          )}
        </section>
      )}
      {data?.connected && data.siteUrl && data.totals && (
        <>
          <p className="muted small">
            {data.siteUrl}, {data.startDate} to {data.endDate}.{" "}
            {formatNumber(data.totals.clicks)}  {pulseT("clicks from")} {" "}
            {formatNumber(data.totals.impressions)}  {pulseT("impressions")}
{data.totals.position
              ? pulseT(", average position {0}", [data.totals.position.toFixed(1)]) : ""}.
          </p>
          <div className="grid-2">
            {table("Top queries", data.queries, "query")}
            {table("Top pages", data.pages, "page")}
          </div>
        </>
      )}
    </section>
  );
}
