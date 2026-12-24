"use client";
import { translate as pulseT, translateOptions as pulseOptions, getStoredLocale } from "../i18n";
import { useCallback, useEffect, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button, CustomSelect, Dialog } from "@pulse/ui";
import { api } from "@/lib/api";
import {
  FIELD_OPTIONS, fieldLabel, FieldFilter, OPERATOR_OPTIONS, operatorLabel,
  PROPERTY_OPERATOR_OPTIONS, PropertyFilter,
} from "@/lib/filters";

type Parameters = {
  filters?: FieldFilter[];
  propertyFilters?: PropertyFilter[];
  match?: string;
  action?: { type: "page" | "event"; value: string };
  rangeDays?: number;
};
type Audience = {
  id: string; type: string; name: string; parameters: Parameters;
  createdAt: string; updatedAt: string;
};

function describe(audience: Audience): string {
  const p = audience.parameters || {};
  const parts: string[] = [];
  if (audience.type === "cohort" && p.action) {
    parts.push(p.action.type === "event"
      ? `Triggered ${p.action.value}`
      : `Viewed ${p.action.value}`);
    if (p.rangeDays) parts.push(`in the last ${p.rangeDays} days`);
  }
  for (const f of p.filters || []) {
    parts.push(`${fieldLabel(f.field)} ${operatorLabel(f.operator)}${f.value ? ` ${f.value}` : ""}`);
  }
  for (const f of p.propertyFilters || []) {
    parts.push(`${f.scope} property ${f.key} ${operatorLabel(f.operator)}${f.value ? ` ${f.value}` : ""}`);
  }
  if (!parts.length) return "No conditions yet";
  return parts.join(p.match === "any" ? " or " : " and ");
}

export default function AudiencePage({ websiteId, type }: { websiteId: string; type: "segment" | "cohort" }) {
  const [rows, setRows] = useState<Audience[]>([]);
  const [editing, setEditing] = useState<Audience | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<Audience | null>(null);
  const [error, setError] = useState("");

  const [name, setName] = useState("");
  const [match, setMatch] = useState("all");
  const [fieldFilters, setFieldFilters] = useState<FieldFilter[]>([]);
  const [propertyFilters, setPropertyFilters] = useState<PropertyFilter[]>([]);
  const [actionType, setActionType] = useState("event");
  const [actionValue, setActionValue] = useState("");
  const [rangeDays, setRangeDays] = useState("0");
  const [formError, setFormError] = useState("");

  const title = type === "segment" ? "Segments" : "Cohorts";
  const singular = type === "segment" ? "segment" : "cohort";

  const load = useCallback(async () => {
    try {
      setRows(await api<Audience[]>(`/api/websites/${websiteId}/segments?type=${type}`));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load {0}", [title.toLowerCase()]));
    }
  }, [websiteId, type, title]);

  useEffect(() => { load(); }, [load]);

  const openEditor = (audience: Audience | null) => {
    const p = audience?.parameters || {};
    setName(audience?.name || "");
    setMatch(p.match || "all");
    setFieldFilters(p.filters || []);
    setPropertyFilters(p.propertyFilters || []);
    setActionType(p.action?.type || "event");
    setActionValue(p.action?.value || "");
    setRangeDays(String(p.rangeDays || 0));
    setFormError("");
    setEditing(audience);
    setCreating(!audience);
  };

  const save = async () => {
    setFormError("");
    if (!name.trim()) { setFormError("Give it a name first."); return; }
    if (type === "cohort" && !actionValue.trim()) {
      setFormError(actionType === "event" ? "Name the event that defines this cohort." : "Name the page that defines this cohort.");
      return;
    }
    const parameters: Parameters = {
      filters: fieldFilters.filter((f) => f.value || f.operator === "set" || f.operator === "not-set"),
      propertyFilters: propertyFilters.filter((f) => f.key.trim()),
      match,
      ...(type === "cohort"
        ? { action: { type: actionType as "page" | "event", value: actionValue.trim() }, rangeDays: Number(rangeDays) || 0 }
        : {}),
    };
    try {
      if (editing) {
        await api(`/api/websites/${websiteId}/segments/${editing.id}`, {
          method: "POST", body: JSON.stringify({ type, name: name.trim(), parameters }),
        });
      } else {
        await api(`/api/websites/${websiteId}/segments`, {
          method: "POST", body: JSON.stringify({ type, name: name.trim(), parameters }),
        });
      }
      setEditing(null);
      setCreating(false);
      load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not save");
    }
  };

  const remove = async () => {
    if (!deleting) return;
    try {
      await api(`/api/websites/${websiteId}/segments/${deleting.id}`, { method: "DELETE" });
      setDeleting(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not delete"));
      setDeleting(null);
    }
  };

  const editorOpen = creating || editing !== null;

  return (
    <>
      <div className="page-header">
        <div>
          <h1>{title}</h1>
          <p>
            {type === "segment"
              ? pulseT("Saved filter sets you can apply on any traffic screen.")
              : pulseT("Visitors who did a specific thing, reusable as a filter on any traffic screen.")}
          </p>
        </div>
        <Button variant="primary" onClick={() => openEditor(null)}>
          <Plus size={16} />  {pulseT("New")} {singular}
        </Button>
      </div>

      {error && <p className="error-text" role="alert">{error}</p>}

      <section className="card" aria-label={title}>
        {!rows.length
          ? (
            <div className="empty">
               {pulseT("No")} {title.toLowerCase()}  {pulseT("yet. Create one and it appears in the filter builder everywhere.")}
</div>
          )
          : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr><th> {pulseT("Name")} </th><th> {pulseT("Definition")} </th><th> {pulseT("Created")} </th><th aria-label={pulseT("Actions")} /></tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td><strong>{row.name}</strong></td>
                      <td className="muted">{describe(row)}</td>
                      <td className="muted">{new Date(row.createdAt).toLocaleDateString(getStoredLocale())}</td>
                      <td style={{ whiteSpace: "nowrap", textAlign: "right" }}>
                        <button className="btn quiet sm" onClick={() => openEditor(row)} aria-label={`Edit ${row.name}`}>
                          <Pencil size={16} />  {pulseT("Edit")}
</button>
                        <button className="btn quiet sm" onClick={() => setDeleting(row)} aria-label={`Delete ${row.name}`}>
                          <Trash2 size={16} />  {pulseT("Delete")}
</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </section>

      {editorOpen && (
        <Dialog title={editing ? `Edit ${singular}` : `New ${singular}`} width={720}
          description={type === "segment"
            ? "A segment is a saved set of filters."
            : "A cohort is the set of visitors who viewed a page or triggered an event."}
          onClose={() => { setEditing(null); setCreating(false); }}>
          <div className="field" style={{ marginBottom: 16 }}>
            <label htmlFor="audience-name"> {pulseT("Name")} </label>
            <input id="audience-name" className="input" value={name}
              placeholder={type === "segment" ? pulseT("Mobile visitors in India") : pulseT("Purchasers, last 90 days")}
              onChange={(e) => setName(e.target.value)} />
          </div>

          {type === "cohort" && (
            <>
              <h3 className="filter-heading"> {pulseT("Defining action")} </h3>
              <div className="filter-row">
                <CustomSelect label={pulseT("Action type")} value={actionType}
                  options={[
                    { value: "event", label: pulseT("Triggered event") },
                    { value: "page", label: pulseT("Viewed page") },
                  ]}
                  onChange={setActionType} />
                <input className="input" style={{ flex: 1, minWidth: 160 }} value={actionValue}
                  aria-label={pulseT("Action value")}
                  placeholder={actionType === "event" ? "purchase" : "/checkout"}
                  onChange={(e) => setActionValue(e.target.value)} />
                <CustomSelect label={pulseT("Action time window")} value={rangeDays}
                  options={[
                    { value: "0", label: pulseT("Any time") },
                    { value: "7", label: pulseT("Last 7 days") },
                    { value: "30", label: pulseT("Last 30 days") },
                    { value: "90", label: pulseT("Last 90 days") },
                    { value: "365", label: pulseT("Last 12 months") },
                  ]}
                  onChange={setRangeDays} />
              </div>
            </>
          )}

          <div style={{ display: "flex", gap: 8, alignItems: "center", margin: "16px 0 4px" }}>
            <span className="small muted"> {pulseT("Extra conditions match")} </span>
            <CustomSelect label={pulseT("Match mode")} value={match}
              options={[{ value: "all", label: pulseT("All conditions") }, { value: "any", label: pulseT("Any condition") }]}
              onChange={setMatch} />
          </div>

          <h3 className="filter-heading"> {pulseT("Field conditions")} </h3>
          {fieldFilters.map((f, i) => (
            <div key={i} className="filter-row">
              <CustomSelect label={pulseT("Field")} value={f.field} options={pulseOptions(FIELD_OPTIONS)}
                onChange={(v) => setFieldFilters(fieldFilters.map((x, j) => (j === i ? { ...x, field: v } : x)))} />
              <CustomSelect label={pulseT("Operator")} value={f.operator} options={pulseOptions(OPERATOR_OPTIONS)}
                onChange={(v) => setFieldFilters(fieldFilters.map((x, j) => (j === i ? { ...x, operator: v } : x)))} />
              <input className="input" style={{ flex: 1, minWidth: 140 }} value={f.value} placeholder={pulseT("Value")}
                aria-label={pulseT("Condition value")}
                disabled={f.operator === "set" || f.operator === "not-set"}
                onChange={(e) => setFieldFilters(fieldFilters.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
              <button className="btn quiet sm" aria-label={pulseT("Remove condition")}
                onClick={() => setFieldFilters(fieldFilters.filter((_, j) => j !== i))}>
                <Trash2 size={16} />
              </button>
            </div>
          ))}
          <Button variant="outline" size="sm"
            onClick={() => setFieldFilters([...fieldFilters, { field: "country", operator: "eq", value: "" }])}>
            <Plus size={16} />  {pulseT("Add field condition")}
</Button>

          <h3 className="filter-heading"> {pulseT("Property conditions")} </h3>
          {propertyFilters.map((f, i) => (
            <div key={i} className="filter-row">
              <CustomSelect label={pulseT("Property scope")} value={f.scope}
                options={[
                  { value: "session", label: pulseT("Session property") },
                  { value: "event", label: pulseT("Event property") },
                ]}
                onChange={(v) => setPropertyFilters(
                  propertyFilters.map((x, j) => (j === i ? { ...x, scope: v as "event" | "session" } : x)),
                )} />
              <input className="input" style={{ flex: 1, minWidth: 110 }} value={f.key} placeholder={pulseT("Property name")}
                aria-label={pulseT("Property name")}
                onChange={(e) => setPropertyFilters(propertyFilters.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)))} />
              <CustomSelect label={pulseT("Operator")} value={f.operator} options={pulseOptions(PROPERTY_OPERATOR_OPTIONS)}
                onChange={(v) => setPropertyFilters(propertyFilters.map((x, j) => (j === i ? { ...x, operator: v } : x)))} />
              <input className="input" style={{ flex: 1, minWidth: 110 }} value={f.value} placeholder={pulseT("Value")}
                aria-label={pulseT("Property value")}
                disabled={["set", "not-set", "true", "false"].includes(f.operator)}
                onChange={(e) => setPropertyFilters(propertyFilters.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
              <button className="btn quiet sm" aria-label={pulseT("Remove property condition")}
                onClick={() => setPropertyFilters(propertyFilters.filter((_, j) => j !== i))}>
                <Trash2 size={16} />
              </button>
            </div>
          ))}
          <Button variant="outline" size="sm"
            onClick={() => setPropertyFilters([...propertyFilters, { scope: "session", key: "", operator: "eq", value: "" }])}>
            <Plus size={16} />  {pulseT("Add property condition")}
</Button>

          {formError && <p className="error-text" role="alert" style={{ marginTop: 16 }}>{formError}</p>}
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 20 }}>
            <Button variant="outline" onClick={() => { setEditing(null); setCreating(false); }}> {pulseT("Cancel")} </Button>
            <Button variant="primary" onClick={save}> {pulseT("Save")} {singular}</Button>
          </div>
        </Dialog>
      )}

      {deleting && (
        <Dialog title={`Delete ${deleting.name}?`} onClose={() => setDeleting(null)}
          description={pulseT("Screens that had this applied will simply stop filtering by it.")}>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button variant="outline" onClick={() => setDeleting(null)}> {pulseT("Keep it")} </Button>
            <Button variant="danger" onClick={remove}> {pulseT("Delete")} </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
