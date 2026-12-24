"use client";
import { translate as pulseT, translateOptions as pulseOptions, getStoredLocale } from "../../i18n";
import {useCallback, useEffect, useState} from "react";
import { Pencil, Plus, Target, Trash2 } from "lucide-react";
import { Button, CustomSelect, Dialog } from "@pulse/ui";
import { api, formatNumber } from "@/lib/api";
import { BarSeries } from "@/components/AnalyticsControls";
import { LoadError, ProgressBar, ReportHeader, useReportQuery } from "@/components/Reports";
import { SkeletonRows } from "@/components/pulse-shared";

type Goal = {
  id: string; name: string; description: string | null;
  parameters: {
    actionType: "page" | "event"; value: string;
    valueAmount?: number; currency?: string;
  };
};
type GoalStat = {
  id: string; name: string; conversions: number; visitors: number;
  totalVisitors: number; conversionRate: number;
  revenue: {
    currency: string; tracked: number; direct: number;
    valuePerConversion: number | null; goalValue: number | null;
    valuePerVisitor: number | null;
  };
  trend: { x: string; conversions: number; visitors: number }[];
};

const CURRENCY_OPTIONS = ["USD", "EUR", "GBP", "INR", "JPY", "AUD", "CAD"]
  .map((code) => ({ value: code, label: code }));

function money(currency: string, amount: number) {
  return `${currency} ${amount.toLocaleString(getStoredLocale(), {
    minimumFractionDigits: amount % 1 ? 2 : 0, maximumFractionDigits: 2,
  })}`;
}

export function GoalsView({ websiteId }: { websiteId: string }) {
  const { range, setRange, filters, setFilters, ready, query } = useReportQuery();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [stats, setStats] = useState<GoalStat[]>([]);
  const [editing, setEditing] = useState<Goal | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [actionType, setActionType] = useState<"page" | "event">("event");
  const [value, setValue] = useState("");
  const [description, setDescription] = useState("");
  const [valueAmount, setValueAmount] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!ready) return;
    setLoading(true);
    try {
      const [goalRows, statRows] = await Promise.all([
        api<Goal[]>(`/api/websites/${websiteId}/goals`),
        api<GoalStat[]>(`/api/websites/${websiteId}/goals/stats?${query}`),
      ]);
      setGoals(goalRows);
      setStats(statRows);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load goals"));
    } finally {
      setLoading(false);
    }
  }, [websiteId, query, ready]);

  useEffect(() => { load(); }, [load]);

  const openAdd = () => {
    setEditing(null); setAdding(true);
    setName(""); setActionType("event"); setValue(""); setDescription("");
    setValueAmount(""); setCurrency("USD");
  };
  const openEdit = (goal: Goal) => {
    setEditing(goal); setAdding(false);
    setName(goal.name); setActionType(goal.parameters.actionType);
    setValue(goal.parameters.value); setDescription(goal.description || "");
    setValueAmount(goal.parameters.valueAmount !== undefined
      ? String(goal.parameters.valueAmount) : "");
    setCurrency(goal.parameters.currency || "USD");
  };

  const save = async () => {
    if (valueAmount.trim() !== ""
      && (!Number.isFinite(Number(valueAmount)) || Number(valueAmount) < 0)) {
      setError(pulseT("Value per conversion needs to be a number, 0 or more, or left empty. Nothing was saved."));
      return;
    }
    setBusy(true); setError("");
    try {
      const body = JSON.stringify({
        name: name.trim(), description: description.trim() || undefined,
        parameters: {
          actionType, value: value.trim(),
          ...(valueAmount.trim() !== "" && Number(valueAmount) >= 0
            ? { valueAmount: Number(valueAmount), currency } : {}),
        },
      });
      if (editing) {
        await api(`/api/websites/${websiteId}/goals/${editing.id}`, { method: "POST", body });
      } else {
        await api(`/api/websites/${websiteId}/goals`, { method: "POST", body });
      }
      setAdding(false); setEditing(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not save the goal"));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (goal: Goal) => {
    setBusy(true);
    try {
      await api(`/api/websites/${websiteId}/goals/${goal.id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not delete the goal"));
    } finally {
      setBusy(false);
    }
  };

  const statFor = (id: string) => stats.find((s) => s.id === id);

  return (
    <>
      <ReportHeader websiteId={websiteId} title={pulseT("Goals")}
        description={pulseT("Conversion targets: a page viewed or an event triggered, with the share of visitors who complete it and what those conversions are worth.")}
        range={range} setRange={setRange} filters={filters} setFilters={setFilters}
        actions={<Button variant="primary" onClick={openAdd}><Plus size={16} />  {pulseT("Add goal")} </Button>} />
      <LoadError error={error} onRetry={load} />

      {loading && !goals.length
        ? (
          <div className="grid-2" aria-label={pulseT("Loading")}>
            {[0, 1].map((i) => (
              <section key={i} className="card"><SkeletonRows rows={5} /></section>
            ))}
          </div>
        )
        : !goals.length && !error
        ? (
          <section className="card empty">
            <Target size={28} style={{ color: "var(--muted)" }} />
            <p> {pulseT("No goals yet. Add one to track a signup, a purchase or any page that matters.")} </p>
            <Button variant="primary" onClick={openAdd}><Plus size={16} />  {pulseT("Add goal")} </Button>
          </section>
        )
        : !goals.length
        ? null
        : (
          <div className="grid-2">
            {goals.map((goal) => {
              const stat = statFor(goal.id);
              return (
                <section key={goal.id} className="card" aria-label={`Goal ${goal.name}`}>
                  <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <h2 style={{ fontSize: 16, margin: "0 0 2px" }}>{goal.name}</h2>
                      <p className="muted small" style={{ margin: 0 }}>
                        {goal.parameters.actionType === "page" ? pulseT("Viewed page") : pulseT("Triggered event")}{" "}
                        <strong style={{ color: "var(--text)" }}>{goal.parameters.value}</strong>
                      </p>
                      {goal.description && (
                        <p className="muted small" style={{ margin: "4px 0 0" }}>{pulseT(goal.description)}</p>
                      )}
                    </div>
                    <button className="btn quiet sm" aria-label={`Edit goal ${goal.name}`}
                      onClick={() => openEdit(goal)}><Pencil size={15} /></button>
                    <button className="btn quiet sm" aria-label={`Delete goal ${goal.name}`}
                      disabled={busy} onClick={() => remove(goal)}><Trash2 size={15} /></button>
                  </div>
                  {stat ? (
                    <>
                      <div style={{ display: "flex", gap: 24, flexWrap: "wrap", margin: "16px 0 12px" }}>
                        <div>
                          <div className="eyebrow"> {pulseT("Conversion rate")} </div>
                          <div className="stat-value">{stat.conversionRate}%</div>
                        </div>
                        <div>
                          <div className="eyebrow"> {pulseT("Conversions")} </div>
                          <div className="stat-value">{formatNumber(stat.conversions)}</div>
                        </div>
                        {stat.revenue.goalValue !== null && (
                          <div>
                            <div className="eyebrow"> {pulseT("Goal value")} </div>
                            <div className="stat-value">
                              {money(stat.revenue.currency, stat.revenue.goalValue)}
                            </div>
                          </div>
                        )}
                        <div>
                          <div className="eyebrow"> {pulseT("Visitors")} </div>
                          <div className="stat-value">
                            {formatNumber(stat.visitors)}
                            <span className="muted" style={{ fontSize: 14, fontWeight: 500 }}>
                              {" "}of {formatNumber(stat.totalVisitors)}
                            </span>
                          </div>
                        </div>
                      </div>
                      {(stat.revenue.goalValue !== null || stat.revenue.tracked > 0) && (
                        <p className="muted small" style={{ margin: "0 0 12px" }}>
                          {stat.revenue.valuePerConversion !== null
                            ? pulseT("{0} per conversion", [money(stat.revenue.currency, stat.revenue.valuePerConversion)])
                            : pulseT("No value set per conversion")}
                          {stat.revenue.valuePerVisitor !== null
                            ? pulseT(" · {0} per visitor", [money(stat.revenue.currency, stat.revenue.valuePerVisitor)])
                            : ""}
                          {pulseT(" · tracked revenue from converting visitors {0}", [money(stat.revenue.currency, stat.revenue.tracked)])}
                        </p>
                      )}
                      <ProgressBar value={stat.conversionRate}
                        label={`${stat.conversionRate}% of visitors converted`} />
                      <div style={{ marginTop: 16 }}>
                        <BarSeries label={`Conversions for ${goal.name} over time`}
                          data={stat.trend.map((t) => ({ x: t.x, value: t.conversions }))} />
                      </div>
                    </>
                  ) : <div className="empty"> {pulseT("Loading goal stats")} </div>}
                </section>
              );
            })}
          </div>
        )}

      {(adding || editing) && (
        <Dialog title={editing ? "Edit goal" : "Add goal"} onClose={() => { setAdding(false); setEditing(null); }}
          description={pulseT("Pick the action that counts as a conversion.")}>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="goal-name"> {pulseT("Name")} </label>
            <input id="goal-name" className="input" value={name} maxLength={100}
              placeholder={pulseT("Completed purchase")} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="field" style={{ marginBottom: 12 }}>
            <span className="field-label"> {pulseT("Action")} </span>
            <CustomSelect label={pulseT("Goal action type")} value={actionType}
              options={[
                { value: "event", label: pulseT("Triggered event") },
                { value: "page", label: pulseT("Viewed page") },
              ]}
              onChange={(v) => setActionType(v as "page" | "event")} />
          </div>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="goal-value">{actionType === "page" ? pulseT("Page path") : pulseT("Event name")}</label>
            <input id="goal-value" className="input" value={value} maxLength={500}
              placeholder={actionType === "page" ? "/checkout" : "purchase"}
              onChange={(e) => setValue(e.target.value)} />
          </div>
          <div className="grid-2" style={{ marginBottom: 12 }}>
            <div className="field">
              <label htmlFor="goal-amount"> {pulseT("Value per conversion (optional)")} </label>
              <input id="goal-amount" className="input" inputMode="decimal" value={valueAmount}
                aria-invalid={valueAmount.trim() !== ""
                  && (!Number.isFinite(Number(valueAmount)) || Number(valueAmount) < 0)}
                placeholder="49" onChange={(e) => setValueAmount(e.target.value)} />
            </div>
            <div className="field">
              <span className="field-label"> {pulseT("Currency")} </span>
              <CustomSelect label={pulseT("Goal currency")} value={currency}
                options={pulseOptions(CURRENCY_OPTIONS)} onChange={setCurrency} />
            </div>
          </div>
          <p className="muted small" style={{ margin: "0 0 12px" }}>
             {pulseT("Goal value is conversions times this amount, shown next to the tracked revenue from visitors who converted.")}
</p>
          <div className="field" style={{ marginBottom: 16 }}>
            <label htmlFor="goal-description"> {pulseT("Description (optional)")} </label>
            <input id="goal-description" className="input" value={description} maxLength={500}
              onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button variant="outline" onClick={() => { setAdding(false); setEditing(null); }}> {pulseT("Cancel")} </Button>
            <Button variant="primary" disabled={busy || !name.trim() || !value.trim()} onClick={save}>
              {editing ? pulseT("Save changes") : pulseT("Add goal")}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

