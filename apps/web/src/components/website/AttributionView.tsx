"use client";
import { translate as pulseT } from "../../i18n";
import {useCallback, useEffect, useState} from "react";
import { CustomSelect, MetricList } from "@pulse/ui";
import { api, formatNumber } from "@/lib/api";
import { StatCells } from "@/components/AnalyticsControls";
import { formatMoney, LoadError, ReportHeader, useReportQuery } from "@/components/Reports";

type Credit = { x: string; conversions: number; visitors: number; revenue: number; share: number };
type Attribution = {
  model: string; totalConversions: number; convertingVisitors: number;
  channel: Credit[]; referrer: Credit[]; utmSource: Credit[]; utmMedium: Credit[];
  utmCampaign: Credit[]; utmContent: Credit[]; utmTerm: Credit[];
};

const PANELS: { key: keyof Attribution; title: string }[] = [
  { key: "channel", title: "Channels" },
  { key: "referrer", title: "Referrers" },
  { key: "utmSource", title: "Campaign source" },
  { key: "utmMedium", title: "Campaign medium" },
  { key: "utmCampaign", title: "Campaigns" },
  { key: "utmContent", title: "Campaign content" },
  { key: "utmTerm", title: "Campaign term" },
];

export function AttributionView({ websiteId }: { websiteId: string }) {
  const { range, setRange, filters, setFilters, ready, query } = useReportQuery();
  const [model, setModel] = useState("last");
  const [conversionType, setConversionType] = useState("event");
  const [conversion, setConversion] = useState("purchase");
  const [applied, setApplied] = useState({ type: "event", value: "purchase" });
  const [currency, setCurrency] = useState("USD");
  const [data, setData] = useState<Attribution | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      const extra = `&model=${model}&conversionType=${applied.type}`
        + `&conversion=${encodeURIComponent(applied.value)}&currency=${currency}`;
      setData(await api<Attribution>(`/api/websites/${websiteId}/attribution?${query}${extra}`));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load attribution"));
    }
  }, [websiteId, query, ready, model, applied, currency]);

  useEffect(() => { load(); }, [load]);

  return (
    <>
      <ReportHeader websiteId={websiteId} title={pulseT("Attribution")}
        description={pulseT("Which channels and campaigns get credit for conversions, by first or last touch.")}
        range={range} setRange={setRange} filters={filters} setFilters={setFilters}
        actions={(
          <CustomSelect label={pulseT("Attribution model")} value={model}
            options={[
              { value: "last", label: pulseT("Last click") },
              { value: "first", label: pulseT("First click") },
            ]}
            onChange={setModel} />
        )} />
      <LoadError error={error} onRetry={load} />

      <section className="card" style={{ marginBottom: 16 }} aria-label={pulseT("Conversion settings")}>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div className="field">
            <span className="field-label"> {pulseT("Conversion")} </span>
            <CustomSelect label={pulseT("Conversion type")} value={conversionType}
              options={[
                { value: "event", label: pulseT("Triggered event") },
                { value: "page", label: pulseT("Viewed page") },
              ]}
              onChange={setConversionType} />
          </div>
          <div className="field" style={{ flex: 1, minWidth: 180 }}>
            <label htmlFor="attribution-conversion">
              {conversionType === "page" ? pulseT("Page path") : pulseT("Event name")}
            </label>
            <input id="attribution-conversion" className="input" value={conversion}
              onChange={(e) => setConversion(e.target.value)} />
          </div>
          <div className="field">
            <span className="field-label"> {pulseT("Revenue currency")} </span>
            <CustomSelect label={pulseT("Revenue currency")} value={currency}
              options={["USD", "EUR", "GBP"].map((c) => ({ value: c, label: c }))}
              onChange={setCurrency} />
          </div>
          <button className="btn primary" disabled={!conversion.trim()}
            onClick={() => setApplied({ type: conversionType, value: conversion.trim() })}>
             {pulseT("Apply")}
</button>
        </div>
      </section>

      {data && (
        <StatCells cells={[
          { label: pulseT("Conversions"), value: formatNumber(data.totalConversions) },
          { label: pulseT("Converting visitors"), value: formatNumber(data.convertingVisitors) },
          {
            label: pulseT("Credited revenue"),
            value: formatMoney(
              data.channel.reduce((a, c) => a + c.revenue, 0), currency,
            ),
            hint: pulseT("{0} click model", [model === "first" ? "First" : "Last"]),
          },
        ]} />
      )}

      {data && !data.totalConversions
        ? (
          <section className="card empty">
             {pulseT("No conversions for")} {applied.value}  {pulseT("in this range. Try a wider range or another conversion.")}
</section>
        )
        : data && (
          <div className="grid-2">
            {PANELS.map((panel) => {
              const rows = data[panel.key] as Credit[];
              return (
                <section key={panel.key} className="card" aria-label={panel.title}>
                  <h2 style={{ fontSize: 16, marginTop: 0 }}>{pulseT(panel.title)}</h2>
                  <MetricList rows={rows.map((r) => ({ label: r.x, value: r.conversions }))}
                    emptyText={pulseT("No credited conversions")} />
                  {rows.some((r) => r.revenue > 0) && (
                    <p className="muted small" style={{ marginBottom: 0 }}>
                       {pulseT("Top by revenue:")} {[...rows].sort((a, b) => b.revenue - a.revenue)[0].x}{" "}
                      ({formatMoney([...rows].sort((a, b) => b.revenue - a.revenue)[0].revenue, currency)})
                    </p>
                  )}
                </section>
              );
            })}
          </div>
        )}
    </>
  );
}

