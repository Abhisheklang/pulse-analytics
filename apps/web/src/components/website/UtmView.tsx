"use client";
import { translate as pulseT } from "../../i18n";
import {useCallback, useEffect, useState} from "react";
import { MetricList } from "@pulse/ui";
import { api } from "@/lib/api";
import { LoadError, PieChart, ReportHeader, useReportQuery } from "@/components/Reports";

type Row = { x: string; y: number; visitors: number; visits: number };
type Utm = Record<string, Row[]>;

const PANELS = [
  { key: "utmSource", title: "Campaign source", hint: "utm_source" },
  { key: "utmMedium", title: "Campaign medium", hint: "utm_medium" },
  { key: "utmCampaign", title: "Campaign name", hint: "utm_campaign" },
  { key: "utmTerm", title: "Campaign term", hint: "utm_term" },
  { key: "utmContent", title: "Campaign content", hint: "utm_content" },
];

export function UtmView({ websiteId }: { websiteId: string }) {
  const { range, setRange, filters, setFilters, ready, query } = useReportQuery();
  const [data, setData] = useState<Utm | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      setData(await api<Utm>(`/api/websites/${websiteId}/utm/metrics?${query}`));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load campaign data"));
    }
  }, [websiteId, query, ready]);

  useEffect(() => { load(); }, [load]);

  const anyData = data && PANELS.some((p) => (data[p.key] || []).length);

  return (
    <>
      <ReportHeader websiteId={websiteId} title={pulseT("UTM")}
        description={pulseT("Campaign parameters from tagged links, ranked by pageviews for each parameter.")}
        range={range} setRange={setRange} filters={filters} setFilters={setFilters} />
      <LoadError error={error} onRetry={load} />

      {data && !anyData
        ? (
          <section className="card empty">
            <p> {pulseT("No campaign-tagged visits in this range.")} </p>
            <p className="small">
               {pulseT("Add parameters such as utm_source and utm_campaign to links you share, and the visits will show up here.")}
</p>
          </section>
        )
        : data && (
          <div className="grid-2">
            {PANELS.map((panel) => {
              const rows = data[panel.key] || [];
              return (
                <section key={panel.key} className="card" aria-label={panel.title}>
                  <h2 style={{ fontSize: 16, margin: "0 0 2px" }}>{pulseT(panel.title)}</h2>
                  <p className="muted small" style={{ marginTop: 0 }}>{pulseT(panel.hint)}</p>
                  {rows.length ? (
                    <>
                      <PieChart label={`${panel.title} share`}
                        rows={rows.map((r) => ({ label: r.x, value: r.y }))} />
                      <div style={{ marginTop: 16 }}>
                        <MetricList rows={rows.map((r) => ({ label: r.x, value: r.y }))} />
                      </div>
                    </>
                  ) : <div className="empty"> {pulseT("No values in this range")} </div>}
                </section>
              );
            })}
          </div>
        )}
    </>
  );
}

