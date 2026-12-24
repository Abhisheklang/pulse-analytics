"use client";
import { translate as pulseT, translateOptions as pulseOptions, getStoredLocale } from "../i18n";
import { useCallback, useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button, CustomSelect } from "@pulse/ui";
import { api } from "@/lib/api";
import { SkeletonRows } from "./pulse-shared";

type ScrollGoalStat = {
  id: string;
  name: string;
  depth: number;
  pathPrefix: string | null;
  conversions: number;
  visitors: number;
};

const DEPTH_OPTIONS = [25, 50, 75, 90, 100]
  .map((depth) => ({ value: String(depth), label: pulseT("{0}% of the page", [depth]) }));

const DAY_OPTIONS = [
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
];

// A scroll goal counts visits that reached at least the chosen depth.
// The tracker already measures depth, so a new goal also counts the
// visits already recorded.
export function ScrollGoalsPanel({ websiteId }: { websiteId: string }) {
  const [goals, setGoals] = useState<ScrollGoalStat[]>([]);
  const [days, setDays] = useState("30");
  const [depth, setDepth] = useState("75");
  const [pathPrefix, setPathPrefix] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api<{ goals: ScrollGoalStat[] }>(
        `/api/websites/${websiteId}/goals/scroll-depth?days=${days}`,
      );
      setGoals(data.goals);
      setError("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : pulseT("Scroll goals could not be loaded"));
    } finally {
      setLoading(false);
    }
  }, [websiteId, days]);

  useEffect(() => { load(); }, [load]);

  async function add() {
    if (busy) return;
    setBusy(true);
    try {
      await api(`/api/websites/${websiteId}/goals/scroll-depth`, {
        method: "POST",
        body: JSON.stringify({
          depth: Number(depth),
          pathPrefix: pathPrefix.trim() || undefined,
          name: name.trim() || undefined,
        }),
      });
      setName("");
      setPathPrefix("");
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : pulseT("That goal could not be saved"));
    } finally {
      setBusy(false);
    }
  }

  async function remove(goal: ScrollGoalStat) {
    setBusy(true);
    try {
      await api(`/api/websites/${websiteId}/goals/scroll-depth`, {
        method: "DELETE",
        body: JSON.stringify({ id: goal.id }),
      });
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : pulseT("That goal could not be removed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" aria-label={pulseT("Scroll depth goals")}>
      <h2> {pulseT("Scroll depth goals")} </h2>
      <p>
         {pulseT("Count readers who got deep into a page, for example everyone who reached 75% of a long article.")}
</p>
      <div className="field" style={{ marginBottom: 12 }}>
        <span className="field-label"> {pulseT("Period")} </span>
        <CustomSelect label={pulseT("Period")} value={days} options={pulseOptions(DAY_OPTIONS)}
          onChange={setDays} minWidth={160} />
      </div>
      {error && <p role="alert">{error}</p>}
      {loading && goals.length === 0 ? (
        <SkeletonRows rows={3} />
      ) : goals.length === 0 && !error ? (
        <p> {pulseT("No scroll goals yet. Add one below and it counts recorded visits right away.")} </p>
      ) : goals.length === 0 ? null : (
        <ul>
          {goals.map((goal) => (
            <li key={goal.id} style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <strong>{goal.name}</strong>
              <span>
                {goal.conversions.toLocaleString()}  {pulseT("visits from")} {" "}
                {goal.visitors.toLocaleString(getStoredLocale())}  {pulseT("visitors")}
</span>
              <button className="btn quiet sm" disabled={busy}
                aria-label={`Remove scroll goal ${goal.name}`}
                onClick={() => remove(goal)}>
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="field" style={{ marginBottom: 12 }}>
        <span className="field-label"> {pulseT("Depth")} </span>
        <CustomSelect label={pulseT("Depth")} value={depth} options={pulseOptions(DEPTH_OPTIONS)}
          onChange={setDepth} minWidth={200} />
      </div>
      <div className="field" style={{ marginBottom: 12 }}>
        <label htmlFor="scroll-goal-path"> {pulseT("Only on pages under (optional)")} </label>
        <input id="scroll-goal-path" className="input" value={pathPrefix}
          onChange={(e) => setPathPrefix(e.target.value)} />
        <p> {pulseT("A path like /blog limits the goal to those pages. Leave it empty for the whole site.")} </p>
      </div>
      <div className="field" style={{ marginBottom: 12 }}>
        <label htmlFor="scroll-goal-name"> {pulseT("Name (optional)")} </label>
        <input id="scroll-goal-name" className="input" value={name}
          onChange={(e) => setName(e.target.value)} />
      </div>
      <Button variant="primary" disabled={busy} onClick={add}>
        <Plus size={16} />  {pulseT("Add scroll goal")}
</Button>
    </section>
  );
}
