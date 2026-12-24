"use client";
import { translate as pulseT, translateOptions as pulseOptions, getStoredLocale } from "../i18n";
import { formatDateTime } from "@/i18n";
import { Fragment, useCallback, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Filter, Plus, Trash2, X } from "lucide-react";
import { Button, CustomSelect, DateRange, Dialog, presetRange } from "@pulse/ui";
import { api } from "@/lib/api";
import {
  emptyFilters, FIELD_OPTIONS, fieldLabel, FieldFilter, FilterState,
  OPERATOR_OPTIONS, operatorLabel, PROPERTY_OPERATOR_OPTIONS, PropertyFilter, SavedAudience,
} from "@/lib/filters";

// Range and filters live in the URL so views are linkable and reproducible.
export function useRangeFilters() {
  const router = useRouter();
  const pathname = usePathname();
  const [range, setRangeState] = useState<DateRange>(() => presetRange("30d"));
  const [filters, setFiltersState] = useState<FilterState>(emptyFilters);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const startAt = params.get("startAt");
    const endAt = params.get("endAt");
    if (!startAt || !endAt) {
      const preferred = window.localStorage.getItem("pulse_default_range");
      if (preferred) setRangeState(presetRange(preferred));
    }
    if (startAt && endAt) {
      setRangeState({
        start: new Date(Number(startAt)), end: new Date(Number(endAt)),
        label: params.get("rangeLabel") || "Custom range",
      });
    }
    try {
      const parsed: FilterState = {
        filters: JSON.parse(params.get("filters") || "[]"),
        propertyFilters: JSON.parse(params.get("propertyFilters") || "[]"),
        match: params.get("match") === "any" ? "any" : "all",
        audiences: JSON.parse(params.get("audiences") || "[]"),
      };
      setFiltersState(parsed);
    } catch {
      setFiltersState(emptyFilters);
    }
    setReady(true);
    // Read the URL once on mount; later changes flow from state to URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sync = useCallback((nextRange: DateRange, nextFilters: FilterState) => {
    const params = new URLSearchParams();
    params.set("startAt", String(nextRange.start.getTime()));
    params.set("endAt", String(nextRange.end.getTime()));
    params.set("rangeLabel", nextRange.label);
    if (nextFilters.filters.length) params.set("filters", JSON.stringify(nextFilters.filters));
    if (nextFilters.propertyFilters.length) params.set("propertyFilters", JSON.stringify(nextFilters.propertyFilters));
    if (nextFilters.match === "any") params.set("match", "any");
    if (nextFilters.audiences.length) params.set("audiences", JSON.stringify(nextFilters.audiences));
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }, [pathname, router]);

  const setRange = useCallback((next: DateRange) => {
    setRangeState(next);
    sync(next, filters);
  }, [filters, sync]);

  const setFilters = useCallback((next: FilterState) => {
    setFiltersState(next);
    sync(range, next);
  }, [range, sync]);

  const addFieldFilter = useCallback((field: string, value: string) => {
    if (!value || value === "(none)" || value === "Direct / none") return;
    setFilters({
      ...filters,
      filters: [...filters.filters.filter((f) => f.field !== field), { field, operator: "eq", value }],
    });
  }, [filters, setFilters]);

  return { range, setRange, filters, setFilters, addFieldFilter, ready };
}

type SegmentRow = { id: string; name: string; type: string };

export function FilterBar({ websiteId, filters, onChange }: {
  websiteId: string; filters: FilterState; onChange: (f: FilterState) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<FilterState>(filters);
  const [audiences, setAudiences] = useState<SegmentRow[]>([]);
  const [audienceError, setAudienceError] = useState("");
  const [suggestError, setSuggestError] = useState("");
  const [suggestions, setSuggestions] = useState<Record<number, string[]>>({});

  useEffect(() => {
    if (open) {
      setDraft(filters);
      api<SegmentRow[]>(`/api/websites/${websiteId}/segments`)
        .then((rows) => { setAudiences(rows); setAudienceError(""); })
        .catch((err) => setAudienceError(
          `Saved segments and cohorts could not be loaded: ${
            err instanceof Error ? err.message : "the server did not answer"}`));
    }
  }, [open, filters, websiteId]);

  const active = filters.filters.length + filters.propertyFilters.length + filters.audiences.length;

  const suggest = async (index: number, field: string, value: string) => {
    if (!value) { setSuggestions({ ...suggestions, [index]: [] }); return; }
    try {
      const rows = await api<{ value: string }[]>(
        `/api/websites/${websiteId}/values?type=${field}&search=${encodeURIComponent(value)}`,
      );
      setSuggestions((prev) => ({ ...prev, [index]: rows.slice(0, 6).map((r) => r.value) }));
    } catch (err) {
      setSuggestions((prev) => ({ ...prev, [index]: [] }));
      setSuggestError(`Value suggestions could not be loaded: ${
        err instanceof Error ? err.message : "the server did not answer"}. You can still type the value.`);
    }
  };

  const updateField = (index: number, patch: Partial<FieldFilter>) => {
    setDraft({ ...draft, filters: draft.filters.map((f, i) => (i === index ? { ...f, ...patch } : f)) });
  };
  const updateProperty = (index: number, patch: Partial<PropertyFilter>) => {
    setDraft({
      ...draft,
      propertyFilters: draft.propertyFilters.map((f, i) => (i === index ? { ...f, ...patch } : f)),
    });
  };
  const toggleAudience = (row: SegmentRow) => {
    const exists = draft.audiences.some((a) => a.id === row.id);
    setDraft({
      ...draft,
      audiences: exists
        ? draft.audiences.filter((a) => a.id !== row.id)
        : [...draft.audiences, { id: row.id, name: row.name, type: row.type }],
    });
  };

  return (
    <div className="filter-bar" style={{ marginBottom: 16 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          <Filter size={16} />  {pulseT("Filters")} {active ? ` (${active})` : ""}
        </Button>
        {filters.filters.map((f, i) => (
          <span key={`f-${i}`} className="chip">
            {fieldLabel(f.field)} {operatorLabel(f.operator)}{f.value ? ` ${f.value}` : ""}
            <button aria-label={`Remove ${fieldLabel(f.field)} filter`}
              onClick={() => onChange({ ...filters, filters: filters.filters.filter((_, j) => j !== i) })}>
              <X size={14} />
            </button>
          </span>
        ))}
        {filters.propertyFilters.map((f, i) => (
          <span key={`p-${i}`} className="chip">
            {f.scope === "event" ? pulseT("Event") : pulseT("Session")}  {pulseT("property")} {f.key} {operatorLabel(f.operator)}{f.value ? ` ${f.value}` : ""}
            <button aria-label={`Remove ${f.key} filter`}
              onClick={() => onChange({ ...filters, propertyFilters: filters.propertyFilters.filter((_, j) => j !== i) })}>
              <X size={14} />
            </button>
          </span>
        ))}
        {filters.audiences.map((a) => (
          <span key={a.id} className="chip">
            {a.type === "cohort" ? pulseT("Cohort") : pulseT("Segment")}: {a.name}
            <button aria-label={`Remove ${a.name}`}
              onClick={() => onChange({ ...filters, audiences: filters.audiences.filter((x) => x.id !== a.id) })}>
              <X size={14} />
            </button>
          </span>
        ))}
        {active > 0 && (
          <button className="btn quiet sm" onClick={() => onChange(emptyFilters)}> {pulseT("Clear all")} </button>
        )}
      </div>

      {open && (
        <Dialog title={pulseT("Filters")} description={pulseT("Narrow this view by page, visitor, event property, session property, segment or cohort.")}
          onClose={() => setOpen(false)} width={720}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 16 }}>
            <span className="small muted"> {pulseT("Match")} </span>
            <CustomSelect label={pulseT("Match mode")} value={draft.match}
              options={[{ value: "all", label: pulseT("All filters") }, { value: "any", label: pulseT("Any filter") }]}
              onChange={(v) => setDraft({ ...draft, match: v as "all" | "any" })} />
          </div>

          <h3 className="filter-heading"> {pulseT("Field filters")} </h3>
          {draft.filters.map((f, i) => (
            <div key={i} className="filter-row">
              <CustomSelect label={pulseT("Field")} value={f.field} options={pulseOptions(FIELD_OPTIONS)}
                onChange={(v) => updateField(i, { field: v })} />
              <CustomSelect label={pulseT("Operator")} value={f.operator} options={pulseOptions(OPERATOR_OPTIONS)}
                onChange={(v) => updateField(i, { operator: v })} />
              <div style={{ position: "relative", flex: 1, minWidth: 140 }}>
                <input className="input" value={f.value} placeholder={pulseT("Value")} aria-label={pulseT("Filter value")}
                  disabled={f.operator === "set" || f.operator === "not-set"}
                  onChange={(e) => { updateField(i, { value: e.target.value }); suggest(i, f.field, e.target.value); }} />
                {(suggestions[i] || []).length > 0 && (
                  <div className="suggest-menu">
                    {suggestions[i].map((value) => (
                      <button key={value} type="button" className="picker-item"
                        onClick={() => { updateField(i, { value }); setSuggestions({ ...suggestions, [i]: [] }); }}>
                        {value}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <button className="btn quiet sm" aria-label={pulseT("Remove filter")}
                onClick={() => setDraft({ ...draft, filters: draft.filters.filter((_, j) => j !== i) })}>
                <Trash2 size={16} />
              </button>
            </div>
          ))}
          <Button variant="outline" size="sm"
            onClick={() => setDraft({ ...draft, filters: [...draft.filters, { field: "path", operator: "eq", value: "" }] })}>
            <Plus size={16} />  {pulseT("Add field filter")}
</Button>

          <h3 className="filter-heading"> {pulseT("Property filters")} </h3>
          {draft.propertyFilters.map((f, i) => (
            <div key={i} className="filter-row">
              <CustomSelect label={pulseT("Property scope")} value={f.scope}
                options={[{ value: "event", label: pulseT("Event property") }, { value: "session", label: pulseT("Session property") }]}
                onChange={(v) => updateProperty(i, { scope: v as "event" | "session" })} />
              <input className="input" style={{ flex: 1, minWidth: 110 }} value={f.key} placeholder={pulseT("Property name")}
                aria-label={pulseT("Property name")} onChange={(e) => updateProperty(i, { key: e.target.value })} />
              <CustomSelect label={pulseT("Operator")} value={f.operator} options={pulseOptions(PROPERTY_OPERATOR_OPTIONS)}
                onChange={(v) => updateProperty(i, { operator: v })} />
              <input className="input" style={{ flex: 1, minWidth: 110 }} value={f.value} placeholder={pulseT("Value")}
                aria-label={pulseT("Property value")}
                disabled={["set", "not-set", "true", "false"].includes(f.operator)}
                onChange={(e) => updateProperty(i, { value: e.target.value })} />
              <button className="btn quiet sm" aria-label={pulseT("Remove property filter")}
                onClick={() => setDraft({ ...draft, propertyFilters: draft.propertyFilters.filter((_, j) => j !== i) })}>
                <Trash2 size={16} />
              </button>
            </div>
          ))}
          <Button variant="outline" size="sm"
            onClick={() => setDraft({
              ...draft,
              propertyFilters: [...draft.propertyFilters, { scope: "event", key: "", operator: "eq", value: "" }],
            })}>
            <Plus size={16} />  {pulseT("Add property filter")}
</Button>

          <h3 className="filter-heading"> {pulseT("Segments and cohorts")} </h3>
          {audienceError && <p className="error-text" role="alert">{audienceError}</p>}
          {suggestError && <p className="error-text" role="alert">{suggestError}</p>}
          {!audiences.length
            ? <p className="muted small"> {pulseT("No saved segments or cohorts yet. Create them from the Audience menu.")} </p>
            : (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {audiences.map((row) => {
                  const selected = draft.audiences.some((a: SavedAudience) => a.id === row.id);
                  return (
                    <button key={row.id} type="button" aria-pressed={selected}
                      className={`btn sm ${selected ? "primary" : "outline"}`}
                      onClick={() => toggleAudience(row)}>
                      {row.type === "cohort" ? pulseT("Cohort") : pulseT("Segment")}: {row.name}
                    </button>
                  );
                })}
              </div>
            )}

          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 20 }}>
            <Button variant="outline" onClick={() => setOpen(false)}> {pulseT("Cancel")} </Button>
            <Button variant="primary" onClick={() => {
              onChange({
                ...draft,
                filters: draft.filters.filter((f) => f.value || f.operator === "set" || f.operator === "not-set"),
                propertyFilters: draft.propertyFilters.filter((f) => f.key.trim()),
              });
              setOpen(false);
            }}> {pulseT("Apply filters")} </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

export function Pagination({ page, pageSize, count, onPage }: {
  page: number; pageSize: number; count: number; onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(count / pageSize));
  if (count <= pageSize) {
    return <p className="muted small" style={{ margin: "12px 0 0" }}>{count.toLocaleString(getStoredLocale())}  {pulseT("results")} </p>;
  }
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 12, flexWrap: "wrap" }}>
      <span className="muted small">{count.toLocaleString(getStoredLocale())}  {pulseT("results, page")} {page} of {pages}</span>
      <span style={{ flex: 1 }} />
      <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        <ChevronLeft size={16} />  {pulseT("Previous")}
</Button>
      <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
         {pulseT("Next")} <ChevronRight size={16} />
      </Button>
    </div>
  );
}

export function StatCells({ cells }: { cells: { label: string; value: string; hint?: string }[] }) {
  return (
    <section className="metrics-bar" style={{ "--stat-cols": cells.length } as React.CSSProperties} aria-label={pulseT("Headline stats")}>
      {cells.map((cell) => (
        <div className="metric-cell" key={cell.label}>
          <div className="eyebrow">{pulseT(cell.label)}</div>
          <div className="stat-value">{cell.value}</div>
          {cell.hint && <span className="muted small">{pulseT(cell.hint)}</span>}
        </div>
      ))}
    </section>
  );
}

export function BarSeries({ data, label, format }: {
  data: { x: string; value: number }[]; label: string; format?: (v: number) => string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  if (!data.length) return <div className="empty"> {pulseT("No data for this range")} </div>;
  const width = 900; const height = 220;
  const fmtEarly = format || ((v: number) => v.toLocaleString());
  const padLeft = Math.max(44, fmtEarly(Math.max(...data.map((d) => d.value), 1)).length * 7.5 + 14);
  const padBottom = 28; const padTop = 12;
  const innerW = width - padLeft - 12;
  const innerH = height - padBottom - padTop;
  const max = Math.max(...data.map((d) => d.value), 1);
  const step = innerW / data.length;
  const barW = Math.max(2, step * 0.68);
  const labelEvery = Math.max(1, Math.ceil(data.length / 8));
  const fmt = format || ((v: number) => v.toLocaleString());
  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} style={{ width: "100%", height: "auto", display: "block" }}
        role="img" aria-label={label}>
        {[0, 0.5, 1].map((f) => {
          const y = padTop + innerH - f * innerH;
          return (
            <g key={f}>
              <line x1={padLeft} x2={width - 12} y1={y} y2={y} stroke="#d9d9d9" />
              <text x={padLeft - 8} y={y + 4} textAnchor="end" fontSize="12" fill="var(--muted)">
                {fmt(Math.round(max * f))}
              </text>
            </g>
          );
        })}
        {data.map((point, i) => {
          const h = (point.value / max) * innerH;
          return (
            <g key={`${point.x}-${i}`} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={padLeft + i * step} y={padTop} width={step} height={innerH} fill="transparent" />
              <rect x={padLeft + i * step + (step - barW) / 2} y={padTop + innerH - h}
                width={barW} height={h} rx="2" fill="var(--chart-primary)" opacity={hover === i ? 0.95 : 0.65} />
              {i % labelEvery === 0 && (
                <text x={padLeft + i * step + step / 2} y={height - 8} textAnchor="middle" fontSize="12" fill="var(--muted)">
                  {new Date(point.x).toLocaleDateString(getStoredLocale(), { month: "short", day: "numeric" })}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <div className="small muted" style={{ textAlign: "center", minHeight: 20 }}>
        {hover !== null
          ? `${formatDateTime(data[hover].x, { month: "short", day: "numeric", hour: "numeric" })}: ${fmt(data[hover].value)}`
          : label}
      </div>
    </div>
  );
}

const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function WeeklyHeat({ grid }: { grid: { day: number; hour: number; pageviews: number; visitors: number }[] }) {
  if (!grid.length) return <div className="empty"> {pulseT("No data for this range")} </div>;
  const max = Math.max(...grid.map((g) => g.pageviews), 1);
  return (
    <div style={{ overflowX: "auto" }}>
      <div style={{ display: "grid", gridTemplateColumns: "36px repeat(24, minmax(16px, 1fr))", gap: 3, minWidth: 560 }}>
        <span />
        {Array.from({ length: 24 }, (_, h) => (
          <span key={h} className="muted" style={{ fontSize: 11, textAlign: "center" }}>{h % 6 === 0 ? h : ""}</span>
        ))}
        {DAY_LABELS.map((label, dayIndex) => (
          <Fragment key={label}>
            <span className="muted small" style={{ alignSelf: "center" }}>{label}</span>
            {grid.filter((g) => g.day === dayIndex + 1).map((cell) => (
              <span key={`${cell.day}-${cell.hour}`}
                title={`${label} ${cell.hour}:00, ${cell.pageviews.toLocaleString(getStoredLocale())} pageviews, ${cell.visitors.toLocaleString(getStoredLocale())} visitors`}
                style={{
                  height: 18, borderRadius: 4,
                  background: cell.pageviews
                    ? `color-mix(in srgb, var(--chart-primary) ${Math.round((0.12 + 0.88 * (cell.pageviews / max)) * 100)}%, transparent)`
                    : "var(--sunken)",
                }} />
            ))}
          </Fragment>
        ))}
      </div>
      <p className="muted small" style={{ marginBottom: 0 }}> {pulseT("Pageviews by weekday and hour. Darker means busier.")} </p>
    </div>
  );
}
