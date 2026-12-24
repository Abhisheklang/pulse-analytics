"use client";
import { translate as pulseT } from "../../i18n";
import {useCallback, useEffect, useState} from "react";
import { Plus, SlidersHorizontal, X } from "lucide-react";
import { Button, Dialog } from "@pulse/ui";
import { api, formatNumber } from "@/lib/api";
import { FIELD_OPTIONS, fieldLabel } from "@/lib/filters";
import { LoadError, ReportHeader, useReportQuery } from "@/components/Reports";

type Breakdown = {
  fields: string[];
  rows: { values: string[]; pageviews: number; events: number; visitors: number; visits: number }[];
};

const EXTRA_FIELDS = [
  { value: "channel", label: "Channel" },
  { value: "screen", label: "Screen size" },
];

export function BreakdownView({ websiteId }: { websiteId: string }) {
  const { range, setRange, filters, setFilters, ready, query } = useReportQuery();
  const [fields, setFields] = useState<string[]>(["path", "country"]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [draft, setDraft] = useState<string[]>(fields);
  const [data, setData] = useState<Breakdown | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      setData(await api<Breakdown>(
        `/api/websites/${websiteId}/breakdown?${query}&fields=${fields.join(",")}&limit=100`,
      ));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load the breakdown"));
    }
  }, [websiteId, query, ready, fields]);

  useEffect(() => { load(); }, [load]);

  const allFields = [...FIELD_OPTIONS, ...EXTRA_FIELDS]
    .filter((f, i, list) => list.findIndex((x) => x.value === f.value) === i);
  const labelFor = (field: string) =>
    allFields.find((f) => f.value === field)?.label || fieldLabel(field);

  const toggleDraft = (field: string) => {
    setDraft(draft.includes(field)
      ? draft.filter((f) => f !== field)
      : draft.length < 4 ? [...draft, field] : draft);
  };

  return (
    <>
      <ReportHeader websiteId={websiteId} title={pulseT("Breakdown")}
        description={pulseT("Group traffic by up to four fields at once, for example page by country by device.")}
        range={range} setRange={setRange} filters={filters} setFilters={setFilters}
        actions={(
          <Button variant="outline" onClick={() => { setDraft(fields); setPickerOpen(true); }}>
            <SlidersHorizontal size={16} />  {pulseT("Choose fields")}
</Button>
        )} />
      <LoadError error={error} onRetry={load} />

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
        {fields.map((field) => (
          <span key={field} className="chip">
            {labelFor(field)}
            {fields.length > 1 && (
              <button aria-label={`Remove ${labelFor(field)}`}
                onClick={() => setFields(fields.filter((f) => f !== field))}>
                <X size={14} />
              </button>
            )}
          </span>
        ))}
        {fields.length < 4 && (
          <button className="btn quiet sm" onClick={() => { setDraft(fields); setPickerOpen(true); }}>
            <Plus size={14} />  {pulseT("Add field")}
</button>
        )}
      </div>

      <section className="card" aria-label={pulseT("Breakdown table")}>
        {!data || !data.rows.length
          ? <div className="empty"> {pulseT("No data for this range and fields")} </div>
          : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    {data.fields.map((field) => <th key={field}>{labelFor(field)}</th>)}
                    <th className="num"> {pulseT("Pageviews")} </th>
                    <th className="num"> {pulseT("Events")} </th>
                    <th className="num"> {pulseT("Visitors")} </th>
                    <th className="num"> {pulseT("Visits")} </th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((row, i) => (
                    <tr key={i}>
                      {row.values.map((value, j) => (
                        <td key={j}>{value === "(none)" ? pulseT("Direct / none") : value}</td>
                      ))}
                      <td className="num">{formatNumber(row.pageviews)}</td>
                      <td className="num">{formatNumber(row.events)}</td>
                      <td className="num">{formatNumber(row.visitors)}</td>
                      <td className="num">{formatNumber(row.visits)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        {data && data.rows.length > 0 && (
          <p className="muted small" style={{ marginBottom: 0 }}>
             {pulseT("Showing the top")} {formatNumber(data.rows.length)}  {pulseT("combinations by pageviews.")}
</p>
        )}
      </section>

      {pickerOpen && (
        <Dialog title={pulseT("Choose breakdown fields")} width={560} onClose={() => setPickerOpen(false)}
          description={pulseT("Pick up to four fields. Order matters: rows group by the first field, then the next.")}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {allFields.map((field) => {
              const selected = draft.includes(field.value);
              return (
                <button key={field.value} type="button" aria-pressed={selected}
                  className={`btn sm ${selected ? "primary" : "outline"}`}
                  onClick={() => toggleDraft(field.value)}>
                  {selected ? `${draft.indexOf(field.value) + 1}. ` : ""}{pulseT(field.label)}
                </button>
              );
            })}
          </div>
          <p className="muted small">
            {draft.length ? pulseT("Selected: {0}", [draft.map(labelFor).join(", ")]) : pulseT("Pick at least one field.")}
          </p>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button variant="outline" onClick={() => setPickerOpen(false)}> {pulseT("Cancel")} </Button>
            <Button variant="primary" disabled={!draft.length}
              onClick={() => { setFields(draft); setPickerOpen(false); }}>
               {pulseT("Apply fields")}
</Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

