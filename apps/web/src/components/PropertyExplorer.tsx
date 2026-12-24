"use client";
import { translate as pulseT } from "../i18n";
import { useEffect, useState } from "react";
import { CustomSelect, MetricList } from "@pulse/ui";
import { api, formatNumber } from "@/lib/api";
import { BarSeries } from "./AnalyticsControls";

type Field = { key: string; dataType: number; count: number; visitors: number };
type PivotRow = { value: string; count: number; visitors: number; visits: number; total: number; average: number };
type NumericStats = { count: number; min: number; max: number; total: number; average: number; median: number };

const TYPE_LABELS: Record<number, string> = {
  1: "Text", 2: "Number", 3: "Yes or no", 4: "Date", 5: "List",
};

export default function PropertyExplorer({ websiteId, scope, query, eventName }: {
  websiteId: string;
  scope: "event" | "session";
  query: string;
  eventName?: string;
}) {
  const [fields, setFields] = useState<Field[]>([]);
  const [property, setProperty] = useState("");
  const [pivot, setPivot] = useState<PivotRow[]>([]);
  const [numeric, setNumeric] = useState<NumericStats | null>(null);
  const [series, setSeries] = useState<{ x: string; value: number }[]>([]);
  const [error, setError] = useState("");
  const [detailError, setDetailError] = useState("");

  const base = scope === "event"
    ? `/api/websites/${websiteId}/event-data`
    : `/api/websites/${websiteId}/session-data`;
  const pivotBase = scope === "event"
    ? `/api/websites/${websiteId}/event-data-pivot`
    : `/api/websites/${websiteId}/session-data-pivot`;
  const seriesBase = scope === "event" ? pivotBase : base;
  const eventQuery = eventName ? `&event=${encodeURIComponent(eventName)}` : "";

  useEffect(() => {
    api<Field[]>(`${base}/properties?${query}${eventQuery}`)
      .then((rows) => {
        setFields(rows);
        setProperty((current) => (rows.some((r) => r.key === current) ? current : rows[0]?.key || ""));
        setError("");
      })
      .catch((err) => setError(err instanceof Error ? err.message : pulseT("Could not load properties")));
  }, [base, query, eventQuery]);

  const field = fields.find((f) => f.key === property);

  useEffect(() => {
    if (!property) { setPivot([]); setNumeric(null); setSeries([]); return; }
    const propQuery = `${query}${eventQuery}&property=${encodeURIComponent(property)}`;
    api<PivotRow[]>(`${pivotBase}?${propQuery}&limit=12`).then((rows) => { setPivot(rows); setDetailError(""); })
      .catch((err) => setDetailError(`Property values could not be loaded: ${err instanceof Error ? err.message : "the server did not answer"}`));
    if (field?.dataType === 2) {
      api<NumericStats>(`${seriesBase}/numeric-stats?${propQuery}`).then(setNumeric)
        .catch((err) => setDetailError(`Numeric stats could not be loaded: ${err instanceof Error ? err.message : "the server did not answer"}`));
      api<{ x: string; total: number }[]>(`${seriesBase}/numeric-series?${propQuery}`)
        .then((rows) => setSeries(rows.map((r) => ({ x: r.x, value: r.total }))))
        .catch((err) => setDetailError(`Property series could not be loaded: ${err instanceof Error ? err.message : "the server did not answer"}`));
    } else if (field?.dataType === 4) {
      setNumeric(null);
      api<{ x: string; count: number }[]>(`${seriesBase}/date-series?${propQuery}`)
        .then((rows) => setSeries(rows.map((r) => ({ x: r.x, value: r.count }))))
        .catch((err) => setDetailError(`Property series could not be loaded: ${err instanceof Error ? err.message : "the server did not answer"}`));
    } else if (field?.dataType === 5) {
      setNumeric(null);
      api<{ x: string; value: string; count: number }[]>(`${seriesBase}/array-series?${propQuery}`)
        .then((rows) => {
          const byValue = new Map<string, number>();
          for (const row of rows) byValue.set(row.value, (byValue.get(row.value) || 0) + row.count);
          setPivot([...byValue.entries()]
            .map(([value, count]) => ({ value, count, visitors: 0, visits: 0, total: 0, average: 0 }))
            .sort((a, b) => b.count - a.count));
          setSeries([]);
        })
        .catch((err) => setDetailError(`Property series could not be loaded: ${err instanceof Error ? err.message : "the server did not answer"}`));
    } else {
      setNumeric(null);
      api<{ x: string; value: string; count: number }[]>(`${seriesBase}/property-series?${propQuery}`)
        .then((rows) => {
          const byBucket = new Map<string, number>();
          for (const row of rows) byBucket.set(row.x, (byBucket.get(row.x) || 0) + row.count);
          setSeries([...byBucket.entries()].sort().map(([x, value]) => ({ x, value })));
        })
        .catch((err) => setDetailError(`Property series could not be loaded: ${err instanceof Error ? err.message : "the server did not answer"}`));
    }
    // field is derived from fields and property, both covered by property.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [property, fields, base, pivotBase, seriesBase, query, eventQuery]);

  if (error) return <p className="error-text" role="alert">{error}</p>;
  if (!fields.length) {
    return <div className="empty"> {pulseT("No")} {scope}  {pulseT("properties in this range yet")} </div>;
  }

  return (
    <div>
      {detailError && <p className="error-text" role="alert">{detailError}</p>}
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 16 }}>
        <CustomSelect label={pulseT("Property")} value={property} minWidth={200}
          options={fields.map((f) => ({ value: f.key, label: `${f.key} (${TYPE_LABELS[f.dataType] || "Text"})` }))}
          onChange={setProperty} />
        {field && (
          <span className="muted small">
             {pulseT("Seen")} {formatNumber(field.count)}  {pulseT("times from")} {formatNumber(field.visitors)}  {pulseT("visitors")}
</span>
        )}
      </div>

      {numeric && numeric.count > 0 && (
        <div className="mini-stats" style={{ marginTop: 0, marginBottom: 16 }}>
          {[
            ["Total", numeric.total], ["Average", numeric.average],
            ["Median", numeric.median], ["Range", `${numeric.min} to ${numeric.max}`],
          ].map(([label, value]) => (
            <div key={label as string}>
              <div className="eyebrow">{label}</div>
              <div style={{ fontSize: 20, fontWeight: 700 }}>{value}</div>
            </div>
          ))}
        </div>
      )}

      {series.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          <BarSeries data={series}
            label={field?.dataType === 2 ? `${property} total over time` : `${property} over time`} />
        </div>
      )}

      <div className="grid-2">
        <div>
          <h3 style={{ fontSize: 14, marginTop: 0 }}> {pulseT("Values")} </h3>
          <MetricList rows={pivot.map((r) => ({ label: r.value, value: r.count }))}
            emptyText={pulseT("No values in this range")} />
        </div>
        <div className="table-wrap">
          <table className="data-table" style={{ minWidth: 320 }}>
            <thead>
              <tr><th> {pulseT("Value")} </th><th className="num"> {pulseT("Count")} </th><th className="num"> {pulseT("Visitors")} </th>
                {field?.dataType === 2 && <th className="num"> {pulseT("Average")} </th>}</tr>
            </thead>
            <tbody>
              {pivot.map((row) => (
                <tr key={row.value}>
                  <td>{row.value}</td>
                  <td className="num">{formatNumber(row.count)}</td>
                  <td className="num">{row.visitors ? formatNumber(row.visitors) : pulseT("Not counted")}</td>
                  {field?.dataType === 2 && <td className="num">{row.average}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
