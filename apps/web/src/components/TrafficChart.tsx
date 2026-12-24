"use client";
import { translate as pulseT, getStoredLocale } from "../i18n";
import { formatDateTime } from "@/i18n";
import { useState } from "react";

export type SeriesPoint = { x: string; pageviews: number; visitors: number };

export type ChartAnnotation = { id: string; date: string; note: string };

export default function TrafficChart({ data, height = 280, annotations = [], viewsLabel = "Pageviews" }: {
  data: SeriesPoint[]; height?: number; annotations?: ChartAnnotation[]; viewsLabel?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  if (!data.length) return <div className="empty"> {pulseT("No data for this range")} </div>;
  const width = 900;
  const padLeft = 44; const padBottom = 28; const padTop = 12;
  const innerW = width - padLeft - 12;
  const innerH = height - padBottom - padTop;
  const max = Math.max(...data.map((d) => d.pageviews + d.visitors), 1);
  const barW = Math.max(2, (innerW / data.length) * 0.72);
  const step = innerW / data.length;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(max * f));
  const labelEvery = Math.max(1, Math.ceil(data.length / 8));
  const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(getStoredLocale(), { month: "short", day: "numeric" });
  const hovered = hover !== null ? data[hover] : null;
  const totalVisitors = data.reduce((sum, d) => sum + d.visitors, 0);
  const totalViews = data.reduce((sum, d) => sum + d.pageviews, 0);
  const peak = data.reduce((best, d) => (d.pageviews > best.pageviews ? d : best), data[0]);
  const summary = `${viewsLabel} and visitors chart. ${data.length} points, `
    + `${totalVisitors.toLocaleString(getStoredLocale())} visitors and ${totalViews.toLocaleString(getStoredLocale())} `
    + `${viewsLabel.toLowerCase()} in total. Busiest point ${fmtDate(peak.x)} with `
    + `${peak.visitors.toLocaleString(getStoredLocale())} visitors and ${peak.pageviews.toLocaleString(getStoredLocale())} `
    + `${viewsLabel.toLowerCase()}.`;
  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label={summary}>
        {ticks.map((tick) => {
          const y = padTop + innerH - (tick / max) * innerH;
          return (
            <g key={tick}>
              <line x1={padLeft} x2={width - 12} y1={y} y2={y} stroke="var(--border)" strokeWidth="1" />
              <text x={padLeft - 8} y={y + 4} textAnchor="end" fontSize="12" fill="var(--muted)">{tick.toLocaleString()}</text>
            </g>
          );
        })}
        {annotations.map((annotation) => {
          const at = new Date(annotation.date).getTime();
          const index = data.findIndex((point, i) => {
            const start = new Date(point.x).getTime();
            const next = data[i + 1] ? new Date(data[i + 1].x).getTime() : start + 86400000;
            return at >= start && at < next;
          });
          if (index < 0) return null;
          const x = padLeft + index * step + step / 2;
          return (
            <g key={annotation.id}>
              <line x1={x} x2={x} y1={padTop} y2={padTop + innerH}
                stroke="#f59e0b" strokeWidth="1.5" strokeDasharray="4 3" />
              <circle cx={x} cy={padTop + 6} r="5" fill="#f59e0b" stroke="#fff" strokeWidth="1.5">
                <title>{new Date(annotation.date).toLocaleDateString(getStoredLocale())}: {annotation.note}</title>
              </circle>
            </g>
          );
        })}
        {data.map((point, i) => {
          const x = padLeft + i * step + (step - barW) / 2;
          const visitorsH = (point.visitors / max) * innerH;
          const viewsH = (point.pageviews / max) * innerH;
          const base = padTop + innerH;
          return (
            <g key={point.x} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={padLeft + i * step} y={padTop} width={step} height={innerH} fill="transparent" />
              <rect x={x} y={base - visitorsH} width={barW} height={visitorsH} rx="2"
                fill="var(--chart-primary)" opacity={hover === i ? 0.9 : 0.6} />
              <rect x={x} y={base - visitorsH - viewsH} width={barW} height={viewsH} rx="2"
                fill="var(--chart-secondary)" opacity={hover === i ? 0.7 : 0.4} />
              {i % labelEvery === 0 && (
                <text x={x + barW / 2} y={height - 8} textAnchor="middle" fontSize="12" fill="var(--muted)">{fmtDate(point.x)}</text>
              )}
            </g>
          );
        })}
      </svg>
      <p className="sr-only">{summary}</p>
      <div style={{ display: "flex", gap: 20, justifyContent: "center", alignItems: "center", minHeight: 24 }}>
        <span className="small"><span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 4, background: "var(--chart-primary)", marginRight: 6 }} /> {pulseT("Visitors")} </span>
        <span className="small"><span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 4, background: "var(--chart-secondary)", marginRight: 6 }} />{viewsLabel}</span>
        {hovered && (
          <span className="small muted">
            {formatDateTime(hovered.x, { month: "short", day: "numeric", hour: "numeric" })}: {hovered.visitors.toLocaleString(getStoredLocale())}  {pulseT("visitors,")} {hovered.pageviews.toLocaleString(getStoredLocale())} {viewsLabel.toLowerCase()}
          </span>
        )}
      </div>
    </div>
  );
}

export function Sparkline({ values }: { values: number[] }) {
  if (!values.length) return null;
  const width = 120; const height = 36;
  const max = Math.max(...values, 1);
  const points = values.map((v, i) => `${(i / Math.max(values.length - 1, 1)) * width},${height - 3 - (v / max) * (height - 6)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ width, height }} aria-hidden>
      <polyline points={points} fill="none" stroke="var(--chart-primary)" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
