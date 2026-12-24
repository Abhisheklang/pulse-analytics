"use client";
import { translate as pulseT, translateOptions as pulseOptions } from "../../i18n";
import {useCallback, useEffect, useState} from "react";
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2, Waypoints, X } from "lucide-react";
import { Button, CustomSelect, Dialog } from "@pulse/ui";
import { api, formatNumber } from "@/lib/api";
import { PROPERTY_OPERATOR_OPTIONS } from "@/lib/filters";
import { LoadError, ProgressBar, ReportHeader, useReportQuery } from "@/components/Reports";
import { SkeletonRows } from "@/components/pulse-shared";

type PropertyFilter = { scope: "event"; key: string; operator: string; value?: string };
type Step = { type: "page" | "event"; value: string; propertyFilters?: PropertyFilter[] };
type Funnel = {
  id: string; name: string; description: string | null;
  parameters: { steps: Step[]; windowDays: number };
};
type FunnelStat = {
  id: string; name: string; totalVisitors: number; overallConversion: number;
  steps: {
    type: string; value: string; visitors: number;
    conversionFromFirst: number; conversionFromPrevious: number; dropoff: number;
  }[];
};

export function FunnelsView({ websiteId }: { websiteId: string }) {
  const { range, setRange, filters, setFilters, ready, query } = useReportQuery();
  const [funnels, setFunnels] = useState<Funnel[]>([]);
  const [stats, setStats] = useState<FunnelStat[]>([]);
  const [editing, setEditing] = useState<Funnel | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [windowDays, setWindowDays] = useState("30");
  const [steps, setSteps] = useState<Step[]>([
    { type: "page", value: "/" }, { type: "event", value: "purchase" },
  ]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!ready) return;
    setLoading(true);
    try {
      const [rows, statRows] = await Promise.all([
        api<Funnel[]>(`/api/websites/${websiteId}/funnels`),
        api<FunnelStat[]>(`/api/websites/${websiteId}/funnels/stats?${query}`),
      ]);
      setFunnels(rows);
      setStats(statRows);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load funnels"));
    } finally {
      setLoading(false);
    }
  }, [websiteId, query, ready]);

  useEffect(() => { load(); }, [load]);

  const openAdd = () => {
    setEditing(null); setAdding(true); setName(""); setDescription(""); setWindowDays("30");
    setSteps([{ type: "page", value: "/" }, { type: "event", value: "purchase" }]);
  };
  const openEdit = (funnel: Funnel) => {
    setEditing(funnel); setAdding(false);
    setName(funnel.name); setDescription(funnel.description || "");
    setWindowDays(String(funnel.parameters.windowDays || 30));
    setSteps(funnel.parameters.steps.map((s) => ({ ...s })));
  };

  const updateStep = (index: number, patch: Partial<Step>) =>
    setSteps(steps.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  const moveStep = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= steps.length) return;
    const next = [...steps];
    [next[index], next[target]] = [next[target], next[index]];
    setSteps(next);
  };

  const valid = name.trim() && steps.length >= 2 && steps.every((s) => s.value.trim())
    && Number(windowDays) >= 1;

  const save = async () => {
    setBusy(true); setError("");
    try {
      const body = JSON.stringify({
        name: name.trim(), description: description.trim() || undefined,
        parameters: {
          windowDays: Math.min(365, Math.max(1, Number(windowDays) || 30)),
          steps: steps.map((s) => ({
            type: s.type, value: s.value.trim(),
            propertyFilters: (s.propertyFilters || []).filter((f) => f.key.trim()),
          })),
        },
      });
      if (editing) {
        await api(`/api/websites/${websiteId}/funnels/${editing.id}`, { method: "POST", body });
      } else {
        await api(`/api/websites/${websiteId}/funnels`, { method: "POST", body });
      }
      setAdding(false); setEditing(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not save the funnel"));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (funnel: Funnel) => {
    setBusy(true);
    try {
      await api(`/api/websites/${websiteId}/funnels/${funnel.id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not delete the funnel"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <ReportHeader websiteId={websiteId} title={pulseT("Funnels")}
        description={pulseT("Ordered steps visitors take, with conversion and drop-off at each step.")}
        range={range} setRange={setRange} filters={filters} setFilters={setFilters}
        actions={<Button variant="primary" onClick={openAdd}><Plus size={16} />  {pulseT("Add funnel")} </Button>} />
      <LoadError error={error} onRetry={load} />

      {loading && !funnels.length
        ? (
          <section className="card" style={{ marginBottom: 16 }} aria-label={pulseT("Loading")}>
            <SkeletonRows rows={5} />
          </section>
        )
        : !funnels.length && !error
        ? (
          <section className="card empty">
            <Waypoints size={28} style={{ color: "var(--muted)" }} />
            <p> {pulseT("No funnels yet. Add one to see where visitors drop off on the way to a conversion.")} </p>
            <Button variant="primary" onClick={openAdd}><Plus size={16} />  {pulseT("Add funnel")} </Button>
          </section>
        )
        : !funnels.length
        ? null
        : funnels.map((funnel) => {
          const stat = stats.find((s) => s.id === funnel.id);
          return (
            <section key={funnel.id} className="card" style={{ marginBottom: 16 }}
              aria-label={`Funnel ${funnel.name}`}>
              <div style={{ display: "flex", gap: 8, alignItems: "flex-start", flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 200 }}>
                  <h2 style={{ fontSize: 16, margin: "0 0 2px" }}>{funnel.name}</h2>
                  <p className="muted small" style={{ margin: 0 }}>
                    {funnel.description || pulseT("Steps completed within {0} days count.", [funnel.parameters.windowDays])}
                  </p>
                </div>
                {stat && (
                  <div style={{ textAlign: "right" }}>
                    <div className="eyebrow"> {pulseT("Overall conversion")} </div>
                    <div className="stat-value">{stat.overallConversion}%</div>
                  </div>
                )}
                <button className="btn quiet sm" aria-label={`Edit funnel ${funnel.name}`}
                  onClick={() => openEdit(funnel)}><Pencil size={15} /></button>
                <button className="btn quiet sm" aria-label={`Delete funnel ${funnel.name}`}
                  disabled={busy} onClick={() => remove(funnel)}><Trash2 size={15} /></button>
              </div>
              {stat ? (
                <div style={{ marginTop: 16, display: "grid", gap: 12 }}>
                  {stat.steps.map((step, i) => (
                    <div key={`${step.value}-${i}`}>
                      <div style={{ display: "flex", gap: 12, alignItems: "baseline", flexWrap: "wrap" }}>
                        <span className="muted small" style={{ minWidth: 52 }}> {pulseT("Step")} {i + 1}</span>
                        <strong style={{ flex: 1, minWidth: 140 }}>
                          {step.type === "page" ? pulseT("Viewed ") : pulseT("Triggered ")}{step.value}
                        </strong>
                        <span>{formatNumber(step.visitors)}  {pulseT("visitors")} </span>
                        <span className="muted small">{step.conversionFromFirst} {pulseT("% of first step")} </span>
                        {i > 0 && (
                          <span className="small" style={{ color: step.dropoff ? "var(--danger-text)" : "var(--success-text)" }}>
                            {step.conversionFromPrevious} {pulseT("% continued,")} {formatNumber(step.dropoff)}  {pulseT("dropped off")}
</span>
                        )}
                      </div>
                      <div style={{ marginLeft: 64, marginTop: 6 }}>
                        <ProgressBar value={step.conversionFromFirst}
                          label={`${step.conversionFromFirst}% reached ${step.value}`} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : <div className="empty"> {pulseT("Loading funnel stats")} </div>}
            </section>
          );
        })}

      {(adding || editing) && (
        <Dialog title={editing ? "Edit funnel" : "Add funnel"} width={720}
          onClose={() => { setAdding(false); setEditing(null); }}
          description={pulseT("Order the steps a visitor takes. A step can also require an event property.")}>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="funnel-name"> {pulseT("Name")} </label>
            <input id="funnel-name" className="input" value={name} maxLength={100}
              placeholder={pulseT("Store checkout funnel")} onChange={(e) => setName(e.target.value)} />
          </div>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
            <div className="field" style={{ flex: 1, minWidth: 200 }}>
              <label htmlFor="funnel-description"> {pulseT("Description (optional)")} </label>
              <input id="funnel-description" className="input" value={description} maxLength={500}
                onChange={(e) => setDescription(e.target.value)} />
            </div>
            <div className="field" style={{ width: 180 }}>
              <label htmlFor="funnel-window"> {pulseT("Conversion window (days)")} </label>
              <input id="funnel-window" className="input" inputMode="numeric" value={windowDays}
                onChange={(e) => setWindowDays(e.target.value.replace(/[^0-9]/g, ""))} />
            </div>
          </div>

          <h3 className="filter-heading"> {pulseT("Steps")} </h3>
          {steps.map((step, i) => (
            <div key={i} style={{
              border: "1px solid var(--border)", borderRadius: 12, padding: 12, marginBottom: 10,
            }}>
              <div className="filter-row" style={{ marginBottom: 0 }}>
                <span className="muted small" style={{ alignSelf: "center", minWidth: 44 }}> {pulseT("Step")} {i + 1}</span>
                <CustomSelect label={`Step ${i + 1} type`} value={step.type}
                  options={[
                    { value: "page", label: pulseT("Viewed page") },
                    { value: "event", label: pulseT("Triggered event") },
                  ]}
                  onChange={(v) => updateStep(i, { type: v as "page" | "event" })} />
                <input className="input" style={{ flex: 1, minWidth: 140 }} value={step.value}
                  aria-label={`Step ${i + 1} value`}
                  placeholder={step.type === "page" ? "/products" : "add-to-cart"}
                  onChange={(e) => updateStep(i, { value: e.target.value })} />
                <button className="btn quiet sm" aria-label={`Move step ${i + 1} up`}
                  disabled={i === 0} onClick={() => moveStep(i, -1)}><ArrowUp size={15} /></button>
                <button className="btn quiet sm" aria-label={`Move step ${i + 1} down`}
                  disabled={i === steps.length - 1} onClick={() => moveStep(i, 1)}><ArrowDown size={15} /></button>
                <button className="btn quiet sm" aria-label={`Remove step ${i + 1}`}
                  disabled={steps.length <= 2}
                  onClick={() => setSteps(steps.filter((_, j) => j !== i))}><X size={15} /></button>
              </div>
              {(step.propertyFilters || []).map((filter, j) => (
                <div key={j} className="filter-row" style={{ margin: "10px 0 0 52px" }}>
                  <input className="input" style={{ flex: 1, minWidth: 110 }} value={filter.key}
                    aria-label={pulseT("Property name")} placeholder={pulseT("Property, for example product")}
                    onChange={(e) => updateStep(i, {
                      propertyFilters: (step.propertyFilters || []).map((f, k) =>
                        k === j ? { ...f, key: e.target.value } : f),
                    })} />
                  <CustomSelect label={pulseT("Property operator")} value={filter.operator}
                    options={pulseOptions(PROPERTY_OPERATOR_OPTIONS)}
                    onChange={(v) => updateStep(i, {
                      propertyFilters: (step.propertyFilters || []).map((f, k) =>
                        k === j ? { ...f, operator: v } : f),
                    })} />
                  <input className="input" style={{ flex: 1, minWidth: 110 }} value={filter.value || ""}
                    aria-label={pulseT("Property value")} placeholder={pulseT("Value")}
                    onChange={(e) => updateStep(i, {
                      propertyFilters: (step.propertyFilters || []).map((f, k) =>
                        k === j ? { ...f, value: e.target.value } : f),
                    })} />
                  <button className="btn quiet sm" aria-label={pulseT("Remove property filter")}
                    onClick={() => updateStep(i, {
                      propertyFilters: (step.propertyFilters || []).filter((_, k) => k !== j),
                    })}><Trash2 size={15} /></button>
                </div>
              ))}
              <button className="btn quiet sm" style={{ margin: "8px 0 0 52px" }}
                onClick={() => updateStep(i, {
                  propertyFilters: [...(step.propertyFilters || []),
                    { scope: "event", key: "", operator: "eq", value: "" }],
                })}>
                <Plus size={14} />  {pulseT("Require a property")}
</button>
            </div>
          ))}
          <Button variant="outline" size="sm" disabled={steps.length >= 8}
            title={steps.length >= 8 ? "8 steps is the limit for one funnel" : undefined}
            onClick={() => setSteps([...steps, { type: "page", value: "" }])}>
            <Plus size={16} />  {pulseT("Add step")}
</Button>
          {steps.length >= 8 && (
            <span className="muted small" style={{ marginLeft: 8 }}> {pulseT("8 steps is the limit for one funnel")} </span>
          )}

          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 20 }}>
            <Button variant="outline" onClick={() => { setAdding(false); setEditing(null); }}> {pulseT("Cancel")} </Button>
            <Button variant="primary" disabled={busy || !valid} onClick={save}>
              {editing ? pulseT("Save changes") : pulseT("Add funnel")}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

