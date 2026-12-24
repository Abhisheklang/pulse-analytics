"use client";
import { useCallback, useEffect, useState } from "react";
import { Flame, MousePointerClick } from "lucide-react";
import { CustomSelect } from "@pulse/ui";
import { api, formatNumber } from "@/lib/api";
import { LoadError, ProgressBar, ReportHeader, useReportQuery } from "@/components/Reports";
import { StatCells } from "@/components/AnalyticsControls";

type HeatmapData = {
  pages: { path: string; clicks: number; scrolls: number }[];
  path: string; width: string;
  clicks: { xPct: number; yPct: number }[];
  clickCount: number;
  scroll: { bands: { from: number; to: number; visitors: number }[]; total: number; avgScroll: number };
};

export function HeatmapsView({ websiteId }: { websiteId: string }) {
  const { range, setRange, filters, setFilters, ready, query } = useReportQuery();
  const [data, setData] = useState<HeatmapData | null>(null);
  const [page, setPage] = useState("");
  const [width, setWidth] = useState("desktop");
  const [mode, setMode] = useState("clicks");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      const params = new URLSearchParams({ width });
      if (page) params.set("path", page);
      const result = await api<HeatmapData>(`/api/websites/${websiteId}/heatmaps?${query}&${params}`);
      setData(result);
      if (!page && result.path) setPage(result.path);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load heatmaps");
    }
  }, [websiteId, query, ready, width, page]);

  useEffect(() => { load(); }, [load]);

  const frameWidth = width === "mobile" ? 390 : width === "tablet" ? 768 : 1100;
  const pages = data?.pages || [];
  const scrollTotal = data?.scroll.total || 0;

  return (
    <>
      <ReportHeader websiteId={websiteId} title="Heatmaps"
        description="Where visitors click and how far they scroll, page by page."
        range={range} setRange={setRange} filters={filters} setFilters={setFilters} />
      <LoadError error={error} onRetry={load} />
      <StatCells cells={[
        { label: "Clicks recorded", value: formatNumber(data?.clickCount || 0) },
        { label: "Scroll readings", value: formatNumber(scrollTotal) },
        { label: "Average scroll", value: `${data?.scroll.avgScroll || 0}%` },
        { label: "Pages with data", value: formatNumber(pages.length) },
      ]} />
      <section className="card" style={{ marginBottom: 16 }} aria-label="Heatmap settings">
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div className="field" style={{ flex: 1, minWidth: 220 }}>
            <span className="field-label">Page</span>
            <CustomSelect label="Heatmap page" value={page} minWidth={280}
              options={pages.length
                ? pages.map((p) => ({ value: p.path, label: `${p.path} (${formatNumber(p.clicks + p.scrolls)})` }))
                : [{ value: "", label: "No pages in this range" }]}
              onChange={setPage} />
          </div>
          <div className="field">
            <span className="field-label">Screen width</span>
            <CustomSelect label="Screen width" value={width}
              options={[
                { value: "desktop", label: "Desktop" },
                { value: "tablet", label: "Tablet" },
                { value: "mobile", label: "Mobile" },
              ]} onChange={setWidth} />
          </div>
          <div className="field">
            <span className="field-label">View</span>
            <CustomSelect label="Heatmap view" value={mode}
              options={[
                { value: "clicks", label: "Clicks" },
                { value: "scroll", label: "Scroll depth" },
              ]} onChange={setMode} />
          </div>
        </div>
      </section>
      <section className="card" aria-label="Heatmap preview">
        <div style={{
          maxWidth: frameWidth, margin: "0 auto", border: "1px solid var(--border)",
          borderRadius: 16, overflow: "hidden", background: "var(--sunken)", transition: "max-width .25s",
        }}>
          <div style={{
            display: "flex", gap: 8, alignItems: "center", padding: "10px 14px",
            borderBottom: "1px solid var(--border)", background: "var(--surface)",
          }}>
            <span style={{ width: 10, height: 10, borderRadius: 5, background: "#fca5a5" }} />
            <span style={{ width: 10, height: 10, borderRadius: 5, background: "#fde047" }} />
            <span style={{ width: 10, height: 10, borderRadius: 5, background: "#86efac" }} />
            <span className="muted small" style={{
              flex: 1, textAlign: "center", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
            }}>{page || "No page selected"}</span>
          </div>
          {mode === "clicks" ? (
            (data?.clickCount || 0) === 0 ? (
              <div className="empty" style={{ padding: "56px 24px" }}>
                <Flame size={30} style={{ color: "var(--muted)" }} />
                <p style={{ fontWeight: 600, color: "var(--text)" }}>
                  No click data for this page at {width} width yet
                </p>
                <p className="small" style={{ maxWidth: 520, margin: "0 auto" }}>
                  Heatmaps are collected by the recorder script. Switch recording on
                  under Replays, add the script to the site, and clicks will build up here.
                </p>
                <p className="small" style={{ marginTop: 16 }}>
                  <MousePointerClick size={15} style={{ verticalAlign: -2 }} />{" "}
                  Pageviews and events for this page are already tracked in Overview and Events.
                </p>
              </div>
            ) : (
              <div style={{ position: "relative", height: 560, background: "var(--surface)", overflow: "hidden" }}
                role="img" aria-label={`Click heatmap for ${page}: ${data?.clickCount} clicks at ${width} width`}>
                {[12, 30, 48, 66, 84].map((top) => (
                  <div key={top} aria-hidden style={{
                    position: "absolute", left: "7%", right: "7%", top: `${top}%`,
                    height: top === 12 ? 44 : 30, borderRadius: 10, background: "var(--sunken)",
                  }} />
                ))}
                {(data?.clicks || []).map((click, i) => (
                  <span key={i} aria-hidden style={{
                    position: "absolute", left: `calc(${click.xPct}% - 26px)`,
                    top: `calc(${Math.min(96, click.yPct * 2.2)}% - 26px)`,
                    width: 52, height: 52, borderRadius: 26,
                    background: "radial-gradient(circle, rgba(220,38,38,.55) 0%, rgba(245,158,11,.35) 45%, rgba(245,158,11,0) 72%)",
                    pointerEvents: "none",
                  }} />
                ))}
                <span className="small" style={{
                  position: "absolute", left: 14, bottom: 12, background: "var(--surface)",
                  border: "1px solid var(--border)", borderRadius: 999, padding: "4px 12px",
                }}>
                  {formatNumber(data?.clickCount || 0)} clicks, hotter where more visitors clicked
                </span>
              </div>
            )
          ) : (
            <div style={{ background: "var(--surface)", padding: 20 }}>
              {scrollTotal === 0 ? (
                <div className="empty">
                  <p style={{ fontWeight: 600, color: "var(--text)" }}>
                    No scroll data for this page at {width} width yet
                  </p>
                  <p className="small">Scroll depth is collected by the recorder script alongside clicks.</p>
                </div>
              ) : (
                <>
                  <p className="muted small" style={{ marginTop: 0 }}>
                    Share of recorded visits that reached each part of {page}.
                    Average deepest scroll was {data?.scroll.avgScroll}%.
                  </p>
                  <div style={{ display: "grid", gap: 8 }}>
                    {(data?.scroll.bands || []).map((band) => {
                      const pct = scrollTotal ? Math.round((band.visitors / scrollTotal) * 100) : 0;
                      return (
                        <div key={band.from} style={{
                          display: "grid", gridTemplateColumns: "110px minmax(0,1fr) 90px",
                          gap: 12, alignItems: "center",
                        }}>
                          <span className="small muted">{band.from} to {band.to}% down</span>
                          <ProgressBar value={pct} label={`${pct}% reached ${band.to}% of the page`} />
                          <span className="small" style={{ textAlign: "right" }}>
                            {pct}% · {formatNumber(band.visitors)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </section>
    </>
  );
}
