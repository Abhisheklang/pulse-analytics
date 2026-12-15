"use client";
import React, { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, X } from "lucide-react";

export function Logo({ size = 30 }: { size?: number }) {
  return (
    <span aria-hidden style={{ display: "inline-flex", width: size, height: size, borderRadius: Math.round(size * 0.3), background: "linear-gradient(135deg,#4f46e5,#7c3aed)", alignItems: "center", justifyContent: "center", flex: "none" }}>
      <svg width={size * 0.66} height={size * 0.66} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M2 12h5l2.5-6 4 12 2.5-6H22" />
      </svg>
    </span>
  );
}

export function Button(props: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string; size?: string }) {
  const { variant = "", size = "", className = "", ...rest } = props;
  return <button {...rest} className={`btn ${variant} ${size} ${className}`} />;
}

export type PickerOption = { value: string; label: string };

export function CustomSelect({ value, options, onChange, label, align = "left", minWidth }: {
  value: string; options: PickerOption[]; onChange: (v: string) => void; label?: string; align?: "left" | "right"; minWidth?: number;
}) {
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const current = options.find((o) => o.value === value);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") setOpen(false);
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setHighlight((h) => Math.min(h + 1, options.length - 1)); }
    if (e.key === "ArrowUp") { e.preventDefault(); setHighlight((h) => Math.max(h - 1, 0)); }
    if (e.key === "Enter" && open) { e.preventDefault(); onChange(options[highlight].value); setOpen(false); }
  };
  return (
    <div className="picker" ref={ref} onKeyDown={onKey}>
      <button type="button" className="picker-trigger" style={minWidth ? { minWidth } : undefined}
        aria-haspopup="listbox" aria-expanded={open} aria-label={label}
        onClick={() => { setHighlight(Math.max(0, options.findIndex((o) => o.value === value))); setOpen(!open); }}>
        <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", textAlign: "left", whiteSpace: "nowrap" }}>{current ? current.label : value}</span>
        <ChevronDown size={16} />
      </button>
      {open && (
        <div className={`picker-menu ${align === "right" ? "right" : ""}`} role="listbox">
          {options.map((o, i) => (
            <button key={o.value} type="button" role="option" aria-selected={o.value === value}
              className={`picker-item ${o.value === value ? "selected" : ""} ${i === highlight ? "highlighted" : ""}`}
              onMouseEnter={() => setHighlight(i)}
              onClick={() => { onChange(o.value); setOpen(false); }}>
              {o.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Dialog({ title, description, onClose, children, width }: {
  title: string; description?: string; onClose: () => void; children: React.ReactNode; width?: number;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="dialog-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title} style={width ? { maxWidth: width } : undefined}>
        <button className="dialog-close" onClick={onClose} aria-label="Close"><X size={16} /></button>
        <h2>{title}</h2>
        {description && <p className="muted small" style={{ marginTop: 0 }}>{description}</p>}
        {children}
      </div>
    </div>
  );
}

export type DateRange = { start: Date; end: Date; label: string };

const PRESETS: { value: string; label: string; days: number }[] = [
  { value: "today", label: "Today", days: 0 },
  { value: "24h", label: "Last 24 hours", days: 1 },
  { value: "7d", label: "Last 7 days", days: 7 },
  { value: "30d", label: "Last 30 days", days: 30 },
  { value: "90d", label: "Last 90 days", days: 90 },
  { value: "6month", label: "Last 6 months", days: 182 },
  { value: "12month", label: "Last 12 months", days: 365 },
];

export function presetRange(value: string): DateRange {
  const preset = PRESETS.find((p) => p.value === value) || PRESETS[3];
  const end = new Date();
  const start = new Date(end);
  if (value === "today") start.setHours(0, 0, 0, 0);
  else start.setDate(start.getDate() - preset.days);
  return { start, end, label: preset.label };
}

function monthGrid(year: number, month: number) {
  const first = new Date(year, month, 1);
  const startDay = (first.getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (Date | null)[] = [];
  for (let i = 0; i < startDay; i++) cells.push(null);
  for (let d = 1; d <= days; d++) cells.push(new Date(year, month, d));
  return cells;
}

export function DateRangePicker({ value, onChange }: { value: DateRange; onChange: (r: DateRange) => void }) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(false);
  const [cursor, setCursor] = useState(() => new Date(value.end.getFullYear(), value.end.getMonth(), 1));
  const [draftStart, setDraftStart] = useState<Date | null>(null);
  const [draftEnd, setDraftEnd] = useState<Date | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) { setOpen(false); setCustom(false); } };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const pickDay = (day: Date) => {
    if (!draftStart || (draftStart && draftEnd)) { setDraftStart(day); setDraftEnd(null); return; }
    if (day < draftStart) { setDraftEnd(draftStart); setDraftStart(day); } else setDraftEnd(day);
  };
  const confirmCustom = () => {
    if (!draftStart) return;
    const end = draftEnd ? new Date(draftEnd) : new Date(draftStart);
    end.setHours(23, 59, 59, 999);
    const fmt = (d: Date) => d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
    onChange({ start: draftStart, end, label: `${fmt(draftStart)} to ${fmt(end)}` });
    setOpen(false); setCustom(false);
  };
  const inDraft = (day: Date) => draftStart && draftEnd && day >= draftStart && day <= draftEnd;
  return (
    <div className="picker date-range-picker" ref={ref}>
      <button type="button" className="picker-trigger" aria-haspopup="dialog" aria-expanded={open}
        onClick={() => { setOpen(!open); setCustom(false); }}>
        <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", textAlign: "left", whiteSpace: "nowrap" }}>{value.label}</span>
        <ChevronDown size={16} />
      </button>
      {open && !custom && (
        <div className="picker-menu right" style={{ minWidth: 200 }}>
          {PRESETS.map((p) => (
            <button key={p.value} type="button" className={`picker-item ${value.label === p.label ? "selected" : ""}`}
              onClick={() => { onChange(presetRange(p.value)); setOpen(false); }}>{p.label}</button>
          ))}
          <div className="picker-sep" />
          <button type="button" className="picker-item" onClick={() => { setCustom(true); setDraftStart(null); setDraftEnd(null); }}>
            Custom range
          </button>
        </div>
      )}
      {open && custom && (
        <div className="picker-menu right" style={{ minWidth: "min(300px, calc(100vw - 32px))", padding: 16 }} role="dialog" aria-label="Custom date range">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
            <button type="button" className="btn quiet sm" aria-label="Previous month"
              onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}><ChevronLeft size={16} /></button>
            <strong style={{ fontSize: 14 }}>{cursor.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</strong>
            <button type="button" className="btn quiet sm" aria-label="Next month"
              onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}><ChevronRight size={16} /></button>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 2, textAlign: "center" }}>
            {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
              <span key={d} className="muted" style={{ fontSize: 12, padding: 4 }}>{d}</span>
            ))}
            {monthGrid(cursor.getFullYear(), cursor.getMonth()).map((day, i) => day ? (
              <button key={i} type="button" onClick={() => pickDay(day)}
                style={{
                  height: 36, border: 0, borderRadius: 10, fontSize: 14,
                  background: (draftStart && day.getTime() === draftStart.getTime()) || (draftEnd && day.getTime() === draftEnd.getTime())
                    ? "var(--primary)" : inDraft(day) ? "rgba(79,70,229,.14)" : "transparent",
                  color: (draftStart && day.getTime() === draftStart.getTime()) || (draftEnd && day.getTime() === draftEnd.getTime()) ? "#fff" : "var(--text)",
                }}>{day.getDate()}</button>
            ) : <span key={i} />)}
          </div>
          <p className="muted small">
            {draftStart ? `Start ${draftStart.toLocaleDateString()}` : "Pick a start day"}
            {draftEnd ? `, end ${draftEnd.toLocaleDateString()}` : draftStart ? ", then an end day" : ""}
          </p>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <button type="button" className="btn outline sm" onClick={() => { setOpen(false); setCustom(false); }}>Cancel</button>
            <button type="button" className="btn primary sm" disabled={!draftStart} onClick={confirmCustom}>Apply</button>
          </div>
        </div>
      )}
    </div>
  );
}

export function MetricList({ rows, emptyText = "No data for this range", onRowClick }: {
  rows: { label: string; value: number }[]; emptyText?: string;
  onRowClick?: (label: string) => void;
}) {
  if (!rows.length) return <div className="empty">{emptyText}</div>;
  const max = Math.max(...rows.map((r) => r.value), 1);
  const total = rows.reduce((a, r) => a + r.value, 0) || 1;
  return (
    <div>
      {rows.map((row) => (
        <div className="metric-row" key={row.label}
          style={onRowClick ? { cursor: "pointer" } : undefined}
          title={onRowClick ? `Filter by ${row.label}` : undefined}
          onClick={onRowClick ? () => onRowClick(row.label) : undefined}>
          <span className="metric-bar" style={{ width: `${Math.max(2, (row.value / max) * 100)}%` }} />
          <span className="metric-label" title={row.label}>{row.label}</span>
          <span className="muted small">{Math.round((row.value / total) * 100)}%</span>
          <span className="metric-value">{row.value.toLocaleString()}</span>
        </div>
      ))}
    </div>
  );
}
