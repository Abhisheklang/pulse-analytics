"use client";
import { translate as pulseT, translateOptions as pulseOptions, getStoredLocale } from "../i18n";
import { useCallback, useEffect, useState } from "react";
import { ArrowDown, ArrowUp, GripVertical, Pencil, Plus, Trash2 } from "lucide-react";
import { Button, CustomSelect, DateRange, Dialog, MetricList } from "@pulse/ui";
import { api, BoardLayout, BoardWidget, formatNumber } from "@/lib/api";
import { rangeQuery } from "@/lib/filters";
import TrafficChart, { SeriesPoint } from "@/components/TrafficChart";
import { BarSeries, WeeklyHeat } from "@/components/AnalyticsControls";
import { PieChart, ProgressBar, formatMoney } from "@/components/Reports";
import WorldMap from "@/components/WorldMap";

export type EntityOption = { id: string; name: string; type: "website" | "link" | "pixel" };

export const WIDGET_CATALOGUE: {
  type: string; label: string; category: string; entity: "website" | "link" | "pixel" | "any" | "none";
  hint: string;
}[] = [
  { type: "website-metrics", label: "Website metrics", category: "Overview", entity: "website", hint: "Visitors, pageviews, visits and bounce rate" },
  { type: "link-metrics", label: "Link metrics", category: "Overview", entity: "link", hint: "Clicks, visitors and visits for a tracked link" },
  { type: "pixel-metrics", label: "Pixel metrics", category: "Overview", entity: "pixel", hint: "Loads, visitors and visits for a tracking pixel" },
  { type: "events-metrics", label: "Event totals", category: "Overview", entity: "website", hint: "Custom events and the visitors behind them" },
  { type: "realtime", label: "Realtime", category: "Overview", entity: "website", hint: "Active visitors and the last 30 minutes" },
  { type: "goal-progress", label: "Goal progress", category: "Overview", entity: "website", hint: "Saved goals with conversion rates" },
  { type: "funnel-steps", label: "Funnel steps", category: "Overview", entity: "website", hint: "Saved funnels step by step" },
  { type: "traffic-chart", label: "Traffic chart", category: "Visualisation", entity: "website", hint: "Visitors and pageviews over time" },
  { type: "events-chart", label: "Events chart", category: "Visualisation", entity: "website", hint: "Custom events over time" },
  { type: "revenue", label: "Revenue", category: "Visualisation", entity: "website", hint: "Revenue total and daily chart" },
  { type: "world-map", label: "Countries", category: "Visualisation", entity: "website", hint: "Where visitors come from, on a country map" },
  { type: "weekly-heat", label: "Weekday heat grid", category: "Visualisation", entity: "website", hint: "Busy hours by weekday" },
  { type: "dimension-table", label: "Breakdown table", category: "Tables", entity: "website", hint: "Pages, referrers, browsers and more" },
  { type: "utm", label: "Campaigns", category: "Tables", entity: "website", hint: "Campaign sources with a share chart" },
  { type: "text", label: "Text block", category: "Content", entity: "none", hint: "A note in your own words" },
];

const DIMENSION_OPTIONS = [
  { value: "path", label: "Pages" },
  { value: "referrer", label: "Referrers" },
  { value: "channel", label: "Channels" },
  { value: "country", label: "Countries" },
  { value: "browser", label: "Browsers" },
  { value: "device", label: "Devices" },
  { value: "os", label: "Systems" },
  { value: "event", label: "Events" },
];

type Stat = { value: number; prev: number };

function Change({ stat }: { stat?: Stat }) {
  if (!stat || !stat.prev) return <span className="muted small"> {pulseT("No previous data")} </span>;
  const pct = Math.round(((stat.value - stat.prev) / stat.prev) * 100);
  return (
    <span className={`change ${pct >= 0 ? "up" : "down"}`}>
      {pct >= 0 ? "▲" : "▼"} {Math.abs(pct)} {pulseT("% vs previous")}
</span>
  );
}

function MiniStats({ cells }: { cells: { label: string; value: string; stat?: Stat }[] }) {
  return (
    <div className="mini-stats" style={{ "--mini-cols": Math.min(cells.length, 4) } as React.CSSProperties}>
      {cells.map((cell) => (
        <div key={cell.label}>
          <div className="eyebrow">{pulseT(cell.label)}</div>
          <div className="stat-value">{cell.value}</div>
          <Change stat={cell.stat} />
        </div>
      ))}
    </div>
  );
}

export function WidgetView({ widget, range, shareToken }: {
  widget: BoardWidget; range: DateRange; shareToken?: string;
}) {
  const [data, setData] = useState<unknown>(null);
  const [error, setError] = useState("");
  const query = rangeQuery(range);
  const headers = shareToken ? { "x-pulse-share-token": shareToken } : undefined;

  const load = useCallback(async () => {
    const id = widget.entityId;
    try {
      setError("");
      switch (widget.type) {
        case "text": setData(null); return;
        case "website-metrics":
          setData(await api(`/api/websites/${id}/stats?${query}`, { headers })); return;
        case "traffic-chart":
          setData(await api(`/api/websites/${id}/pageviews?${query}`, { headers })); return;
        case "events-chart": {
          const rows = await api<{ x: string; events: number }[]>(
            `/api/websites/${id}/events/series?${query}`, { headers });
          setData(rows.map((r) => ({ x: r.x, value: r.events }))); return;
        }
        case "events-metrics":
          setData(await api(`/api/websites/${id}/events/stats?${query}`, { headers })); return;
        case "realtime":
          setData(await api(`/api/realtime/${id}`, { headers })); return;
        case "goal-progress":
          setData(await api(`/api/websites/${id}/goals/stats?${query}`, { headers })); return;
        case "funnel-steps":
          setData(await api(`/api/websites/${id}/funnels/stats?${query}`, { headers })); return;
        case "revenue": {
          const [stats, chart] = await Promise.all([
            api(`/api/websites/${id}/revenue/stats?${query}`, { headers }),
            api<{ x: string; total: number }[]>(`/api/websites/${id}/revenue/chart?${query}`, { headers }),
          ]);
          setData({ stats, chart: chart.map((r) => ({ x: r.x, value: r.total })) }); return;
        }
        case "world-map":
          setData(await api(`/api/websites/${id}/metrics?${query}&type=country&limit=100`, { headers })); return;
        case "weekly-heat":
          setData(await api(`/api/websites/${id}/sessions/weekly?${query}`, { headers })); return;
        case "dimension-table":
          setData(await api(
            `/api/websites/${id}/metrics?${query}&type=${widget.dimension || "path"}&limit=8`, { headers })); return;
        case "utm":
          setData(await api(`/api/websites/${id}/utm/metrics?${query}`, { headers })); return;
        case "link-metrics":
          setData(await api(`/api/links/charts?linkId=${id}&${query}`, { headers })); return;
        case "pixel-metrics":
          setData(await api(`/api/pixels/charts?pixelId=${id}&${query}`, { headers })); return;
        default:
          setError(pulseT("Unknown widget")); return;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load this widget"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widget.type, widget.entityId, widget.dimension, query, shareToken]);

  useEffect(() => { load(); }, [load]);

  if (widget.type === "text") {
    return <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{widget.text || pulseT("Add a note in the editor.")}</p>;
  }
  if (error) return <div className="empty">{error}</div>;
  if (!data) return <div className="empty"> {pulseT("Loading")} </div>;

  switch (widget.type) {
    case "website-metrics": {
      const s = data as Record<string, Stat>;
      const bounce = s.visits.value ? Math.round((s.bounces.value / s.visits.value) * 100) : 0;
      return <MiniStats cells={[
        { label: pulseT("Visitors"), value: formatNumber(s.visitors.value), stat: s.visitors },
        { label: pulseT("Pageviews"), value: formatNumber(s.pageviews.value), stat: s.pageviews },
        { label: pulseT("Visits"), value: formatNumber(s.visits.value), stat: s.visits },
        { label: pulseT("Bounce rate"), value: `${bounce}%` },
      ]} />;
    }
    case "link-metrics":
    case "pixel-metrics": {
      const d = data as { stats: Record<string, Stat>; series: SeriesPoint[] };
      const label = widget.type === "link-metrics" ? "Clicks" : "Loads";
      return (
        <div>
          <MiniStats cells={[
            { label, value: formatNumber(d.stats.views.value), stat: d.stats.views },
            { label: pulseT("Visitors"), value: formatNumber(d.stats.visitors.value), stat: d.stats.visitors },
            { label: pulseT("Visits"), value: formatNumber(d.stats.visits.value), stat: d.stats.visits },
          ]} />
          <div style={{ marginTop: 12 }}><TrafficChart data={d.series} height={170} viewsLabel={label} /></div>
        </div>
      );
    }
    case "traffic-chart":
      return <TrafficChart data={data as SeriesPoint[]} height={230} />;
    case "events-chart":
      return <BarSeries data={data as { x: string; value: number }[]} label={pulseT("Custom events")} />;
    case "events-metrics": {
      const s = data as Record<string, Stat | number>;
      const pick = (key: string): Stat => typeof s[key] === "object"
        ? s[key] as Stat : { value: Number(s[key] || 0), prev: 0 };
      return <MiniStats cells={[
        { label: pulseT("Events"), value: formatNumber(pick("events").value), stat: pick("events") },
        { label: pulseT("Visitors"), value: formatNumber(pick("visitors").value), stat: pick("visitors") },
      ]} />;
    }
    case "realtime": {
      const d = data as { active: number; totals: Record<string, number>; series: SeriesPoint[] };
      return (
        <div>
          <MiniStats cells={[
            { label: pulseT("Online now"), value: formatNumber(d.active) },
            { label: pulseT("Visitors, 30 min"), value: formatNumber(d.totals.visitors) },
            { label: pulseT("Pageviews, 30 min"), value: formatNumber(d.totals.pageviews) },
            { label: pulseT("Events, 30 min"), value: formatNumber(d.totals.events) },
          ]} />
          <div style={{ marginTop: 12 }}><TrafficChart data={d.series} height={170} viewsLabel="Pageviews" /></div>
        </div>
      );
    }
    case "goal-progress": {
      const goals = data as { id: string; name: string; conversions: number; conversionRate: number; revenue?: { currency: string; goalValue: number | null } }[];
      if (!goals.length) return <div className="empty"> {pulseT("No goals saved for this website yet")} </div>;
      return (
        <div>
          {goals.map((goal) => (
            <div key={goal.id} style={{ marginBottom: 14 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                <strong>{goal.name}</strong>
                <span className="muted small">{formatNumber(goal.conversions)}  {pulseT("conversions ·")} {goal.conversionRate} {pulseT("% of visitors")} {goal.revenue?.goalValue !== null && goal.revenue?.goalValue !== undefined ? pulseT(" · value {0} {1}", [goal.revenue.currency, goal.revenue.goalValue.toLocaleString(getStoredLocale())]) : ""}</span>
              </div>
              <ProgressBar value={goal.conversionRate} label={`${goal.name} conversion rate`} />
            </div>
          ))}
        </div>
      );
    }
    case "funnel-steps": {
      const funnels = data as {
        id: string; name: string; overallConversion: number;
        steps: { type: string; value: string; visitors: number; conversionFromFirst: number }[];
      }[];
      if (!funnels.length) return <div className="empty"> {pulseT("No funnels saved for this website yet")} </div>;
      return (
        <div>
          {funnels.map((funnel) => (
            <div key={funnel.id} style={{ marginBottom: 18 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                <strong>{funnel.name}</strong>
                <span className="muted small">{funnel.overallConversion} {pulseT("% end to end")} </span>
              </div>
              {funnel.steps.map((step, i) => (
                <div key={i} style={{ marginTop: 8 }}>
                  <div className="small" style={{ display: "flex", justifyContent: "space-between" }}>
                    <span>{step.value}</span>
                    <span className="muted">{formatNumber(step.visitors)}  {pulseT("visitors ·")} {step.conversionFromFirst}%</span>
                  </div>
                  <ProgressBar value={step.conversionFromFirst} label={`${funnel.name} step ${i + 1}`} />
                </div>
              ))}
            </div>
          ))}
        </div>
      );
    }
    case "revenue": {
      const d = data as {
        stats: { currency: string; total: Stat; transactions: Stat; customers: Stat };
        chart: { x: string; value: number }[];
      };
      return (
        <div>
          <MiniStats cells={[
            { label: pulseT("Revenue"), value: formatMoney(d.stats.total.value, d.stats.currency), stat: d.stats.total },
            { label: pulseT("Transactions"), value: formatNumber(d.stats.transactions.value), stat: d.stats.transactions },
            { label: pulseT("Customers"), value: formatNumber(d.stats.customers.value), stat: d.stats.customers },
          ]} />
          <div style={{ marginTop: 12 }}>
            <BarSeries data={d.chart} label={pulseT("Daily revenue")} format={(v) => formatMoney(v, d.stats.currency)} />
          </div>
        </div>
      );
    }
    case "world-map": {
      const rows = data as { x: string; y: number }[];
      return (
        <div>
          <WorldMap rows={rows} />
          <MetricList rows={rows.map((r) => ({ label: r.x, value: r.y }))} />
        </div>
      );
    }
    case "dimension-table": {
      const rows = data as { x: string; y: number }[];
      return <MetricList rows={rows.map((r) => ({ label: r.x, value: r.y }))} />;
    }
    case "weekly-heat":
      return <WeeklyHeat grid={data as { day: number; hour: number; pageviews: number; visitors: number }[]} />;
    case "utm": {
      const d = data as Record<string, { x: string; y: number }[]>;
      const rows = d.utmSource || [];
      if (!rows.length) return <div className="empty"> {pulseT("No campaign traffic in this range")} </div>;
      return (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, alignItems: "start" }}>
          <MetricList rows={rows.map((r) => ({ label: r.x, value: r.y }))} />
          <PieChart rows={rows.map((r) => ({ label: r.x, value: r.y }))} label={pulseT("Campaign source share")} />
        </div>
      );
    }
    default:
      return <div className="empty"> {pulseT("Unknown widget")} </div>;
  }
}

export function BoardGrid({ layout, range, shareToken }: {
  layout: BoardLayout; range: DateRange; shareToken?: string;
}) {
  if (!layout?.rows?.length) {
    return <div className="card empty"> {pulseT("Nothing here yet. Open the editor to add widgets.")} </div>;
  }
  return (
    <div>
      {layout.rows.map((row) => (
        <div key={row.id} className="board-row"
          style={{ gridTemplateColumns: row.columns.map((c) => `${c.width || 6}fr`).join(" ") }}>
          {row.columns.map((column) => (
            <section key={column.id} className="card widget-card">
              {column.widget ? (
                <>
                  <h2 style={{ fontSize: 16, margin: "0 0 4px" }}>{column.widget.title || pulseT("Widget")}</h2>
                  {column.widget.description && (
                    <p className="muted small" style={{ marginTop: 0 }}>{pulseT(column.widget.description)}</p>
                  )}
                  <WidgetView widget={column.widget} range={range} shareToken={shareToken} />
                </>
              ) : <div className="empty"> {pulseT("Empty column")} </div>}
            </section>
          ))}
        </div>
      ))}
    </div>
  );
}

let counter = 0;
const newId = (prefix: string) => `${prefix}-${Date.now()}-${counter++}`;

export function BoardEditor({ layout, onChange, entities, range }: {
  layout: BoardLayout;
  onChange: (layout: BoardLayout) => void;
  entities: EntityOption[];
  range: DateRange;
}) {
  const [picker, setPicker] = useState<{ rowId: string; columnId: string } | null>(null);
  const [dragRow, setDragRow] = useState<string | null>(null);

  const updateRow = (rowId: string, fn: (row: BoardLayout["rows"][number]) => BoardLayout["rows"][number]) => {
    onChange({ rows: layout.rows.map((row) => row.id === rowId ? fn(row) : row) });
  };
  const moveRow = (rowId: string, delta: number) => {
    const index = layout.rows.findIndex((r) => r.id === rowId);
    const target = index + delta;
    if (target < 0 || target >= layout.rows.length) return;
    const rows = [...layout.rows];
    const [row] = rows.splice(index, 1);
    rows.splice(target, 0, row);
    onChange({ rows });
  };
  const dropOnRow = (targetId: string) => {
    if (!dragRow || dragRow === targetId) return;
    const from = layout.rows.findIndex((r) => r.id === dragRow);
    const to = layout.rows.findIndex((r) => r.id === targetId);
    const rows = [...layout.rows];
    const [row] = rows.splice(from, 1);
    rows.splice(to, 0, row);
    onChange({ rows });
    setDragRow(null);
  };

  return (
    <div>
      {layout.rows.map((row, rowIndex) => (
        <div key={row.id} className="editor-row"
          onDragOver={(e) => e.preventDefault()}
          onDrop={() => dropOnRow(row.id)}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 12, flexWrap: "wrap" }}>
            <span draggable onDragStart={() => setDragRow(row.id)} onDragEnd={() => setDragRow(null)}
              style={{ cursor: "grab", display: "inline-flex", alignItems: "center", gap: 6 }}
              title={pulseT("Drag to reorder this row")}>
              <GripVertical size={16} /> <strong className="small"> {pulseT("Row")} {rowIndex + 1}</strong>
            </span>
            <span style={{ flex: 1 }} />
            <Button variant="quiet" size="sm" onClick={() => moveRow(row.id, -1)} aria-label={pulseT("Move row up")}><ArrowUp size={14} /></Button>
            <Button variant="quiet" size="sm" onClick={() => moveRow(row.id, 1)} aria-label={pulseT("Move row down")}><ArrowDown size={14} /></Button>
            {row.columns.length >= 3 && (
              <span className="muted small"> {pulseT("3 columns is the limit for one row")} </span>
            )}
            <Button variant="outline" size="sm" disabled={row.columns.length >= 3}
              title={row.columns.length >= 3 ? "3 columns is the limit for one row" : undefined}
              onClick={() => updateRow(row.id, (r) => ({ ...r, columns: [...r.columns, { id: newId("c"), width: 6, widget: null }] }))}>
              <Plus size={14} />  {pulseT("Add column")}
</Button>
            <Button variant="quiet" size="sm" aria-label={pulseT("Remove row")}
              onClick={() => onChange({ rows: layout.rows.filter((r) => r.id !== row.id) })}>
              <Trash2 size={14} />
            </Button>
          </div>
          <div className="board-row" style={{ marginBottom: 0, gridTemplateColumns: row.columns.map((c) => `${c.width || 6}fr`).join(" ") }}>
            {row.columns.map((column) => (
              <div key={column.id} className="editor-cell">
                {column.widget ? (
                  <>
                    <div style={{ display: "flex", gap: 6, alignItems: "flex-start" }}>
                      <strong style={{ flex: 1 }}>{column.widget.title || column.widget.type}</strong>
                      <Button variant="quiet" size="sm" aria-label={pulseT("Edit widget")}
                        onClick={() => setPicker({ rowId: row.id, columnId: column.id })}><Pencil size={14} /></Button>
                      <Button variant="quiet" size="sm" aria-label={pulseT("Remove widget")}
                        onClick={() => updateRow(row.id, (r) => ({
                          ...r, columns: r.columns.map((c) => c.id === column.id ? { ...c, widget: null } : c),
                        }))}><Trash2 size={14} /></Button>
                    </div>
                    <WidgetView widget={column.widget} range={range} />
                  </>
                ) : (
                  <div className="empty">
                    <p> {pulseT("Empty column")} </p>
                    <Button variant="primary" size="sm" onClick={() => setPicker({ rowId: row.id, columnId: column.id })}>
                      <Plus size={14} />  {pulseT("Add widget")}
</Button>
                  </div>
                )}
                <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 12, flexWrap: "wrap" }}>
                  <span className="muted small"> {pulseT("Width")} </span>
                  <CustomSelect label={pulseT("Column width")} value={String(column.width || 6)}
                    onChange={(v) => updateRow(row.id, (r) => ({
                      ...r, columns: r.columns.map((c) => c.id === column.id ? { ...c, width: Number(v) } : c),
                    }))}
                    options={[
                      { value: "3", label: pulseT("Narrow") },
                      { value: "4", label: pulseT("Third") },
                      { value: "6", label: pulseT("Half") },
                      { value: "8", label: pulseT("Wide") },
                      { value: "12", label: pulseT("Full") },
                    ]} />
                  {row.columns.length > 1 && (
                    <Button variant="quiet" size="sm"
                      onClick={() => updateRow(row.id, (r) => ({ ...r, columns: r.columns.filter((c) => c.id !== column.id) }))}>
                       {pulseT("Remove column")}
</Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
      <Button variant="outline" onClick={() => onChange({
        rows: [...layout.rows, { id: newId("r"), columns: [{ id: newId("c"), width: 12, widget: null }] }],
      })}>
        <Plus size={16} />  {pulseT("Add row")}
</Button>

      {picker && (
        <WidgetPicker
          entities={entities}
          range={range}
          initial={layout.rows.find((r) => r.id === picker.rowId)
            ?.columns.find((c) => c.id === picker.columnId)?.widget || null}
          onClose={() => setPicker(null)}
          onPick={(widget) => {
            updateRow(picker.rowId, (r) => ({
              ...r, columns: r.columns.map((c) => c.id === picker.columnId ? { ...c, widget } : c),
            }));
            setPicker(null);
          }}
        />
      )}
    </div>
  );
}

function WidgetPicker({ entities, range, initial, onClose, onPick }: {
  entities: EntityOption[]; range: DateRange; initial: BoardWidget | null;
  onClose: () => void; onPick: (widget: BoardWidget) => void;
}) {
  const [type, setType] = useState(initial?.type || "website-metrics");
  const entry = WIDGET_CATALOGUE.find((w) => w.type === type) || WIDGET_CATALOGUE[0];
  const matching = entities.filter((e) => entry.entity === "any" || e.type === entry.entity);
  const [entityId, setEntityId] = useState(initial?.entityId || "");
  const [title, setTitle] = useState(initial?.title || "");
  const [description, setDescription] = useState(initial?.description || "");
  const [dimension, setDimension] = useState(initial?.dimension || "path");
  const [text, setText] = useState(initial?.text || "");
  const chosenEntity = matching.find((e) => e.id === entityId) || matching[0];
  const draft: BoardWidget = {
    type,
    title: title || entry.label,
    description: description || undefined,
    entityType: entry.entity === "none" ? undefined : chosenEntity?.type,
    entityId: entry.entity === "none" ? undefined : chosenEntity?.id,
    dimension: type === "dimension-table" ? dimension : undefined,
    text: type === "text" ? text : undefined,
  };
  const categories = [...new Set(WIDGET_CATALOGUE.map((w) => w.category))];

  return (
    <Dialog title={pulseT("Choose a widget")} onClose={onClose} width={760}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }} className="widget-picker-grid">
        <div style={{ maxHeight: 480, overflowY: "auto", paddingRight: 4 }}>
          {categories.map((category) => (
            <div key={category}>
              <div className="nav-heading" style={{ paddingLeft: 0 }}>{category}</div>
              {WIDGET_CATALOGUE.filter((w) => w.category === category).map((item) => (
                <button key={item.type} type="button"
                  className={`picker-item ${type === item.type ? "selected" : ""}`}
                  style={{ display: "block", border: type === item.type ? "1px solid var(--primary)" : "1px solid transparent", marginBottom: 4 }}
                  onClick={() => { setType(item.type); setEntityId(""); }}>
                  <strong style={{ display: "block" }}>{pulseT(item.label)}</strong>
                  <span className="muted small">{pulseT(item.hint)}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
        <div>
          {entry.entity !== "none" && (
            <div className="field" style={{ marginBottom: 10 }}>
              <span className="field-label">{entry.entity === "website" ? pulseT("Website") : entry.entity === "link" ? pulseT("Link") : pulseT("Pixel")}</span>
              {matching.length ? (
                <CustomSelect label={pulseT("Widget entity")} value={chosenEntity?.id || ""}
                  onChange={setEntityId}
                  options={matching.map((e) => ({ value: e.id, label: e.name }))} />
              ) : <p className="muted small"> {pulseT("No")} {entry.entity} {pulseT("s yet. Create one first, then add this widget.")} </p>}
            </div>
          )}
          {type === "dimension-table" && (
            <div className="field" style={{ marginBottom: 10 }}>
              <span className="field-label"> {pulseT("Breakdown")} </span>
              <CustomSelect label={pulseT("Breakdown dimension")} value={dimension} onChange={setDimension}
                options={pulseOptions(DIMENSION_OPTIONS)} />
            </div>
          )}
          <div className="field" style={{ marginBottom: 10 }}>
            <label htmlFor="widget-title"> {pulseT("Title")} </label>
            <input id="widget-title" className="input" value={title} placeholder={entry.label}
              onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="field" style={{ marginBottom: 10 }}>
            <label htmlFor="widget-description"> {pulseT("Description")} </label>
            <input id="widget-description" className="input" value={description}
              onChange={(e) => setDescription(e.target.value)} />
          </div>
          {type === "text" && (
            <div className="field" style={{ marginBottom: 10 }}>
              <label htmlFor="widget-text"> {pulseT("Text")} </label>
              <textarea id="widget-text" className="input" style={{ height: 110, paddingTop: 10 }}
                value={text} onChange={(e) => setText(e.target.value)} />
            </div>
          )}
          <div className="eyebrow" style={{ margin: "14px 0 6px" }}> {pulseT("Preview")} </div>
          <div className="card" style={{ padding: 16 }}>
            <strong style={{ display: "block", marginBottom: 8 }}>{pulseT(draft.title)}</strong>
            {(entry.entity === "none" || chosenEntity)
              ? <WidgetView widget={draft} range={range} />
              : <div className="empty"> {pulseT("Pick an entity to preview")} </div>}
          </div>
        </div>
      </div>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 16 }}>
        <Button variant="outline" onClick={onClose}> {pulseT("Cancel")} </Button>
        <Button variant="primary" disabled={entry.entity !== "none" && !chosenEntity}
          onClick={() => onPick(draft)}>
           {pulseT("Use this widget")}
</Button>
      </div>
    </Dialog>
  );
}

export async function loadEntities(): Promise<EntityOption[]> {
  const [websites, links, pixels] = await Promise.all([
    api<{ id: string; name: string }[]>("/api/websites"),
    api<{ id: string; name: string }[]>("/api/links"),
    api<{ id: string; name: string }[]>("/api/pixels"),
  ]);
  return [
    ...websites.map((w) => ({ id: w.id, name: w.name, type: "website" as const })),
    ...links.map((l) => ({ id: l.id, name: l.name, type: "link" as const })),
    ...pixels.map((p) => ({ id: p.id, name: p.name, type: "pixel" as const })),
  ];
}
