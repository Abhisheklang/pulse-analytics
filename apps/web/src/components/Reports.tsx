"use client";
import { translate as pulseT, getStoredLocale } from "../i18n";
import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, NotebookPen, Pencil, Plus, Trash2 } from "lucide-react";
import { Button, DateRangePicker, Dialog } from "@pulse/ui";
import { useT } from "@/i18n";
import { api, formatNumber } from "@/lib/api";
import { filterQuery, rangeQuery } from "@/lib/filters";
import { FilterBar, useRangeFilters } from "@/components/AnalyticsControls";

export function useReportQuery() {
  const state = useRangeFilters();
  const query = `${rangeQuery(state.range)}${filterQuery(state.filters)}`;
  return { ...state, query };
}

export function ReportHeader({ websiteId, title, description, range, setRange, filters, setFilters, actions }: {
  websiteId: string; title: string; description: string;
  range: ReturnType<typeof useRangeFilters>["range"];
  setRange: ReturnType<typeof useRangeFilters>["setRange"];
  filters: ReturnType<typeof useRangeFilters>["filters"];
  setFilters: ReturnType<typeof useRangeFilters>["setFilters"];
  actions?: React.ReactNode;
}) {
  const t = useT();
  return (
    <>
      <div className="page-header">
        <div>
          <h1>{t(title)}</h1>
          <p>{t(description)}</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          {actions}
          <DateRangePicker value={range} onChange={setRange} />
        </div>
      </div>
      <FilterBar websiteId={websiteId} filters={filters} onChange={setFilters} />
    </>
  );
}

export function LoadError({ error, onRetry }: { error: string; onRetry: () => void }) {
  const t = useT();
  if (!error) return null;
  return (
    <div className="card empty" style={{ marginBottom: 16 }}>
      <p className="error-text" role="alert">{error}</p>
      <Button variant="outline" onClick={onRetry}>{t("Try again")}</Button>
    </div>
  );
}

export function ProgressBar({ value, label }: { value: number; label?: string }) {
  const pct = Math.min(100, Math.max(0, value));
  return (
    <div role="img" aria-label={label || `${pct}%`}
      style={{ height: 10, borderRadius: 5, background: "var(--sunken)", overflow: "hidden", minWidth: 80 }}>
      <div style={{ width: `${pct}%`, height: "100%", borderRadius: 5, background: "var(--primary)" }} />
    </div>
  );
}

const PIE_COLORS = ["var(--chart-primary)", "var(--chart-secondary)", "#0ea5e9", "#14b8a6", "#f59e0b", "#ec4899", "#22c55e", "#8b5cf6"];

export function PieChart({ rows, label }: { rows: { label: string; value: number }[]; label: string }) {
  const total = rows.reduce((a, r) => a + r.value, 0);
  if (!total) return <div className="empty"> {pulseT("No data for this range")} </div>;
  const size = 150; const radius = 62; const center = size / 2;
  let angle = -Math.PI / 2;
  const slices = rows.slice(0, 8).map((row, i) => {
    const sweep = (row.value / total) * Math.PI * 2;
    const start = angle; angle += sweep;
    const x1 = center + radius * Math.cos(start); const y1 = center + radius * Math.sin(start);
    const x2 = center + radius * Math.cos(angle); const y2 = center + radius * Math.sin(angle);
    const large = sweep > Math.PI ? 1 : 0;
    const path = sweep >= Math.PI * 2 - 0.001
      ? `M ${center - radius} ${center} a ${radius} ${radius} 0 1 0 ${radius * 2} 0 a ${radius} ${radius} 0 1 0 ${-radius * 2} 0`
      : `M ${center} ${center} L ${x1} ${y1} A ${radius} ${radius} 0 ${large} 1 ${x2} ${y2} Z`;
    return { ...row, path, color: PIE_COLORS[i % PIE_COLORS.length] };
  });
  return (
    <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
      <svg viewBox={`0 0 ${size} ${size}`} style={{ width: 140, height: 140, flex: "none" }}
        role="img" aria-label={label}>
        {slices.map((slice) => (
          <path key={slice.label} d={slice.path} fill={slice.color} stroke="var(--surface)" strokeWidth="2">
            <title>{pulseT(slice.label)}: {formatNumber(slice.value)}</title>
          </path>
        ))}
      </svg>
      <div style={{ flex: 1, minWidth: 160 }}>
        {slices.map((slice) => (
          <div key={slice.label} style={{ display: "flex", gap: 8, alignItems: "center", padding: "3px 0" }}>
            <span style={{ width: 10, height: 10, borderRadius: 3, background: slice.color, flex: "none" }} />
            <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
              title={slice.label}>{pulseT(slice.label)}</span>
            <span className="muted small">{Math.round((slice.value / total) * 100)}%</span>
            <strong>{formatNumber(slice.value)}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}

export function formatMoney(value: number, currency: string) {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency", currency, maximumFractionDigits: value % 1 ? 2 : 0,
    }).format(value);
  } catch {
    return `${currency} ${value.toLocaleString(getStoredLocale())}`;
  }
}

export type Annotation = {
  id: string; date: string; allDay: boolean; note: string;
};

export function DayPicker({ value, onChange, label }: {
  value: Date; onChange: (d: Date) => void; label?: string;
}) {
  const [cursor, setCursor] = useState(() => new Date(value.getFullYear(), value.getMonth(), 1));
  useEffect(() => {
    setCursor(new Date(value.getFullYear(), value.getMonth(), 1));
  }, [value]);
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const startDay = (first.getDay() + 6) % 7;
  const days = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
  const cells: (Date | null)[] = [
    ...Array.from({ length: startDay }, () => null),
    ...Array.from({ length: days }, (_, i) => new Date(cursor.getFullYear(), cursor.getMonth(), i + 1)),
  ];
  return (
    <div role="group" aria-label={label || "Pick a day"} style={{ border: "1px solid var(--border)", borderRadius: 12, padding: 12, maxWidth: 340 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
        <button type="button" className="btn quiet sm" aria-label={pulseT("Previous month")}
          onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}>
          <ChevronLeft size={16} />
        </button>
        <strong style={{ fontSize: 14 }}>
          {cursor.toLocaleDateString(getStoredLocale(), { month: "long", year: "numeric" })}
        </strong>
        <button type="button" className="btn quiet sm" aria-label={pulseT("Next month")}
          onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}>
          <ChevronRight size={16} />
        </button>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 2, textAlign: "center" }}>
        {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
          <span key={d} className="muted" style={{ fontSize: 12, padding: 4 }}>{d}</span>
        ))}
        {cells.map((day, i) => day ? (
          <button key={i} type="button" onClick={() => onChange(day)}
            aria-pressed={day.toDateString() === value.toDateString()}
            aria-label={day.toLocaleDateString(getStoredLocale(),
              { weekday: "long", month: "long", day: "numeric", year: "numeric" })}
            style={{
              height: 44, border: 0, borderRadius: 10, fontSize: 14,
              background: day.toDateString() === value.toDateString() ? "var(--primary)" : "transparent",
              color: day.toDateString() === value.toDateString() ? "var(--on-primary)" : "var(--text)",
            }}>{day.getDate()}</button>
        ) : <span key={i} />)}
      </div>
    </div>
  );
}

export function AnnotationsButton({ websiteId, onChanged }: {
  websiteId: string; onChanged?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Annotation[]>([]);
  const [editing, setEditing] = useState<Annotation | null>(null);
  const [adding, setAdding] = useState(false);
  const [date, setDate] = useState<Date>(() => new Date());
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setRows(await api<Annotation[]>(`/api/websites/${websiteId}/annotations`));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load annotations"));
    }
  }, [websiteId]);

  useEffect(() => { if (open) load(); }, [open, load]);

  const startAdd = () => { setEditing(null); setAdding(true); setDate(new Date()); setNote(""); };
  const startEdit = (row: Annotation) => {
    setEditing(row); setAdding(false); setDate(new Date(row.date)); setNote(row.note);
  };

  const save = async () => {
    setBusy(true); setError("");
    try {
      const body = JSON.stringify({ date: date.toISOString(), allDay: true, note: note.trim() });
      if (editing) {
        await api(`/api/websites/${websiteId}/annotations/${editing.id}`, { method: "POST", body });
      } else {
        await api(`/api/websites/${websiteId}/annotations`, { method: "POST", body });
      }
      setEditing(null); setAdding(false); setNote("");
      await load();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not save the annotation"));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (row: Annotation) => {
    setBusy(true); setError("");
    try {
      await api(`/api/websites/${websiteId}/annotations/${row.id}`, { method: "DELETE" });
      await load();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not delete the annotation"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button variant="outline" className="annotations-btn" onClick={() => setOpen(true)}>
        <NotebookPen size={16} />  {pulseT("Annotations")}
</Button>
      {open && (
        <Dialog title={pulseT("Annotations")} width={640} onClose={() => setOpen(false)}
          description={pulseT("Dated notes shown as markers on the traffic chart, for launches, campaigns and changes.")}>
          {error && <p className="error-text" role="alert">{error}</p>}
          {!rows.length && !adding
            ? <div className="empty"> {pulseT("No annotations yet. Add the first note below.")} </div>
            : (
              <div style={{ marginBottom: 16 }}>
                {rows.map((row) => (
                  <div key={row.id} style={{
                    display: "flex", gap: 12, alignItems: "center", padding: "10px 0",
                    borderBottom: "1px solid var(--border)",
                  }}>
                    <span className="muted small" style={{ flex: "none", minWidth: 96 }}>
                      {new Date(row.date).toLocaleDateString(getStoredLocale(), {
                        month: "short", day: "numeric", year: "numeric",
                      })}
                    </span>
                    <span style={{ flex: 1, minWidth: 0 }}>{row.note}</span>
                    <button className="btn quiet sm" aria-label={`Edit annotation ${row.note}`}
                      onClick={() => startEdit(row)}><Pencil size={15} /></button>
                    <button className="btn quiet sm" aria-label={`Delete annotation ${row.note}`}
                      disabled={busy} onClick={() => remove(row)}><Trash2 size={15} /></button>
                  </div>
                ))}
              </div>
            )}
          {(adding || editing) ? (
            <div>
              <div className="field" style={{ marginBottom: 12 }}>
                <span className="field-label"> {pulseT("Date")} </span>
                <DayPicker value={date} onChange={setDate} />
              </div>
              <div className="field" style={{ marginBottom: 12 }}>
                <label htmlFor="annotation-note"> {pulseT("Note")} </label>
                <input id="annotation-note" className="input" value={note} maxLength={500}
                  placeholder={pulseT("What happened on this day?")}
                  onChange={(e) => setNote(e.target.value)} />
              </div>
              <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                <Button variant="outline" onClick={() => { setAdding(false); setEditing(null); }}>
                   {pulseT("Cancel")}
</Button>
                <Button variant="primary" disabled={busy || !note.trim()} onClick={save}>
                  {editing ? pulseT("Save changes") : pulseT("Add annotation")}
                </Button>
              </div>
            </div>
          ) : (
            <Button variant="primary" onClick={startAdd}><Plus size={16} />  {pulseT("Add annotation")} </Button>
          )}
        </Dialog>
      )}
    </>
  );
}
