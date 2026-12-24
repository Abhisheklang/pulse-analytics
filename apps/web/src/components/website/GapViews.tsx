"use client";
import { translate as pulseT, translateOptions as pulseOptions } from "../../i18n";
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bot, Braces, Flag, Gauge, Import, KeyRound, LayoutGrid, Network, Radio,
  Search, ShieldCheck, SlidersHorizontal, Sparkles, Table2, UsersRound,
} from "lucide-react";
import { Button, CustomSelect, useFocusTrap } from "@pulse/ui";
import { api, formatNumber } from "@/lib/api";
import { PageHead, PeriodPicker, copyText, COPY_FAILED, tabListKeyDown } from "@/components/pulse-shared";
import { DayPicker, LoadError } from "@/components/Reports";
import {
  formatDateTime, getStoredLocale, getTimeFormat, setTimeFormat as storeTimeFormat, useT, type TimeFormat,
} from "@/i18n";
import { StatCells } from "@/components/AnalyticsControls";

/* More tools screens. Every panel talks to /api/pulse/websites/{id}/gaps/*
   through gapsFetch. Failures are surfaced with the server reason and a
   retry, never flattened into an empty state: broken must not look like
   "nothing configured yet". */

type Row = Record<string, unknown>;

async function gapsFetch<T>(websiteId: string, path: string, init?: RequestInit): Promise<T> {
  return api<T>(`/api/pulse/websites/${websiteId}/gaps/${path}`, init);
}

function errorText(err: unknown, fallback = "the server did not answer"): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

function asRows(value: unknown): Row[] {
  if (Array.isArray(value)) return value as Row[];
  if (value && typeof value === "object") {
    const obj = value as Row;
    for (const key of ["data", "items", "rows", "results"]) {
      if (Array.isArray(obj[key])) return obj[key] as Row[];
    }
  }
  return [];
}

function text(value: unknown, fallback = "-"): string {
  if (value === null || value === undefined || value === "") return fallback;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

function num(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function rangeQuery(days: string): string {
  const end = Date.now();
  const start = end - Number(days || "30") * 86400000;
  const tz = window.localStorage.getItem("pulse_timezone")
    || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  return `startAt=${start}&endAt=${end}&timezone=${encodeURIComponent(tz)}`;
}

const card = { marginBottom: 16 } as const;
const rowFlex = { display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" } as const;

function Empty({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="empty">
      <p style={{ fontWeight: 600, color: "var(--text)", marginBottom: 4 }}>{title}</p>
      <p className="small" style={{ margin: 0 }}>{hint}</p>
    </div>
  );
}

function Notice({ text: value }: { text: string }) {
  return (
    <p className="small" role="status" aria-live="polite"
      style={value ? { margin: "0 0 12px" } : { margin: 0, height: 0, overflow: "hidden" }}>
      {value}
    </p>
  );
}

function Field({ label, children, grow }: { label: string; children: React.ReactNode; grow?: boolean }) {
  const id = useId();
  const child = React.Children.only(children) as React.ReactElement;
  const isNativeField = typeof child.type === "string"
    && ["input", "textarea"].includes(child.type);
  return (
    <div className="field" style={grow ? { flex: 1, minWidth: 180 } : undefined}>
      <label htmlFor={isNativeField ? id : undefined} id={`${id}-label`}>{label}</label>
      {isNativeField
        ? React.cloneElement(child as React.ReactElement<{ id?: string }>,
          { id: (child.props as { id?: string }).id || id })
        : children}
    </div>
  );
}

function Toggle({ label, checked, onChange }: {
  label: string; checked: boolean; onChange: (v: boolean) => void;
}) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
      className="btn outline sm" style={{ justifyContent: "space-between", minWidth: 170 }}>
      <span>{label}</span>
      <span aria-hidden style={{
        width: 34, height: 18, borderRadius: 999, flexShrink: 0,
        background: checked ? "var(--primary)" : "var(--sunken)",
        border: "1px solid var(--border)", position: "relative",
      }}>
        <span style={{
          position: "absolute", top: 1, left: checked ? 16 : 1, width: 14, height: 14,
          borderRadius: 999, background: "var(--surface)", transition: "left .15s",
        }} />
      </span>
    </button>
  );
}

function DataTable({ columns, rows, emptyTitle, emptyHint, error, onRetry }: {
  columns: { key: string; label: string; format?: (v: unknown, r: Row) => string }[];
  rows: Row[]; emptyTitle: string; emptyHint: string;
  error?: string; onRetry?: () => void;
}) {
  if (error) return <LoadError error={error} onRetry={onRetry || (() => undefined)} />;
  if (rows.length === 0) return <Empty title={emptyTitle} hint={emptyHint} />;
  return (
    <div className="table-wrap" style={{ overflowX: "auto" }}>
      <table className="data-table" style={{ width: "100%" }}>
        <thead><tr>{columns.map((c) => <th key={c.key}>{pulseT(c.label)}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={text(r.id, String(i))}>
              {columns.map((c) => (
                <td key={c.key}>{c.format ? c.format(r[c.key], r) : text(r[c.key])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function useGapsList(websiteId: string, path: string, deps: unknown[] = []) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const data = await gapsFetch<unknown>(websiteId, path);
      setRows(asRows(data));
      setError("");
    } catch (err) {
      setError(pulseT("This list could not be loaded: {0}. Nothing here is shown as empty on purpose; try again.", [errorText(err)]));
    }
    setLoaded(true);
  }, [websiteId, path, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  return { rows, loaded, error, reload: load, setRows };
}

async function postForm(
  websiteId: string, path: string, body: Row,
  setNotice: (s: string) => void, doneText: string,
): Promise<boolean> {
  try {
    await gapsFetch<Row>(websiteId, path, {
      method: "POST", body: JSON.stringify(body),
    });
  } catch (err) {
    setNotice(pulseT("Not saved: {0}", [errorText(err)]));
    return false;
  }
  setNotice(doneText);
  return true;
}

/* ---------------- Bots report and tracker controls ---------------- */

const BOT_CATEGORIES = [
  "Search crawlers", "AI crawlers", "AI agents", "Social preview",
  "Monitoring", "Scrapers", "Headless browsers", "Other bots",
];

function BotsPanel({ websiteId, days }: { websiteId: string; days: string }) {
  const report = useGapsList(websiteId, `bots?days=${days}`, [days]);
  const [config, setConfig] = useState<Row>({});
  const [notice, setNotice] = useState("");
  const [listKind, setListKind] = useState("cidr");
  const [listValue, setListValue] = useState("");
  const [tracker, setTracker] = useState<Row>({});

  useEffect(() => {
    gapsFetch<Row>(websiteId, "bots/config").then(setConfig)
      .catch((err) => setNotice(pulseT("Bot settings could not be loaded: {0}", [errorText(err)])));
    gapsFetch<Row>(websiteId, "tracker").then(setTracker)
      .catch((err) => setNotice(pulseT("Tracker settings could not be loaded: {0}", [errorText(err)])));
  }, [websiteId]);

  const totalBlocked = report.rows.reduce((sum, r) => sum + num(r.count ?? r.blocked ?? r.visits), 0);
  const byCategory = BOT_CATEGORIES.map((name) => ({
    name,
    count: report.rows
      .filter((r) => text(r.category, "").toLowerCase() === name.toLowerCase())
      .reduce((s, r) => s + num(r.count ?? r.blocked), 0),
  })).filter((c) => c.count > 0);

  const saveConfig = async (next: Row) => {
    const prev = config;
    setConfig(next);
    if (!await postForm(websiteId, "bots/config", next, setNotice, "Bot settings saved.")) {
      setConfig(prev);
    }
  };
  const saveTracker = async (next: Row) => {
    const prev = tracker;
    setTracker(next);
    if (!await postForm(websiteId, "tracker", next, setNotice, "Tracker settings saved.")) {
      setTracker(prev);
    }
  };
  const toggle = (store: Row, key: string, save: (r: Row) => void) => (
    <Toggle label={key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase()).replace("Ai", "AI")} checked={Boolean(store[key])}
      onChange={(v) => save({ ...store, [key]: v })} />
  );

  return (
    <>
      <Notice text={notice} />
      <StatCells cells={[
        { label: pulseT("Blocked visits"), value: formatNumber(totalBlocked) },
        { label: pulseT("Bot sources seen"), value: formatNumber(report.rows.length) },
        { label: pulseT("Categories hit"), value: formatNumber(byCategory.length) },
        { label: pulseT("Detection level"), value: text(config.level, "Basic") },
      ]} />
      <div className="grid-2" style={card}>
        <section className="card" aria-label={pulseT("Bots report")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Blocked traffic")} </h2>
          <DataTable rows={report.rows} error={report.error} onRetry={report.reload} emptyTitle={pulseT("No blocked bot traffic in this range")}
            emptyHint="Bot visits are stored apart from visitor data and listed here by source and category."
            columns={[
              { key: "name", label: pulseT("Source"), format: (v, r) => text(v ?? r.userAgent ?? r.source) },
              { key: "category", label: pulseT("Category") },
              { key: "country", label: pulseT("Country") },
              { key: "count", label: pulseT("Blocked"), format: (v, r) => formatNumber(num(v ?? r.blocked)) },
              { key: "lastSeenAt", label: pulseT("Last seen"), format: (v) => v ? new Date(String(v)).toLocaleDateString(getStoredLocale()) : "-" },
            ]} />
          {byCategory.length > 0 && (
            <p className="small muted" style={{ marginBottom: 0 }}>
              {byCategory.map((c) => `${c.name}: ${formatNumber(c.count)}`).join(" · ")}
            </p>
          )}
        </section>
        <section className="card" aria-label={pulseT("Bot detection settings")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Detection and exclusions")} </h2>
          <div style={{ ...rowFlex, marginBottom: 12 }}>
            <Field label={pulseT("Detection level")}>
              <CustomSelect label={pulseT("Detection level")} value={text(config.level, "basic")}
                options={[
                  { value: "off", label: pulseT("Off") }, { value: "basic", label: pulseT("Basic") },
                  { value: "strict", label: pulseT("Strict") },
                ]}
                onChange={(v) => saveConfig({ ...config, level: v })} />
            </Field>
            {toggle(config, "blockAiCrawlers", saveConfig)}
            {toggle(config, "rateAnomalyChecks", saveConfig)}
          </div>
          <div style={rowFlex}>
            <Field label={pulseT("Exclusion list")}>
              <CustomSelect label={pulseT("Exclusion list")} value={listKind}
                options={[
                  { value: "cidr", label: pulseT("IP or CIDR range") },
                  { value: "asn", label: pulseT("ASN") },
                  { value: "userAgent", label: pulseT("User agent text") },
                  { value: "queryParam", label: pulseT("Query parameter") },
                  { value: "hostname", label: pulseT("Hostname") },
                  { value: "allowedOrigin", label: pulseT("Allowed origin") },
                  { value: "trustedIp", label: pulseT("Trusted IP (bypass)") },
                ]}
                onChange={setListKind} />
            </Field>
            <Field label={pulseT("Value")} grow>
              <input className="input" value={listValue} placeholder="203.0.113.0/24"
                onChange={(e) => setListValue(e.target.value)} />
            </Field>
            <Button variant="primary" onClick={async () => {
              if (!listValue.trim()) return;
              const ok = await postForm(websiteId, "bots/exclusions",
                { kind: listKind, value: listValue.trim() }, setNotice, "Exclusion added.");
              if (ok) setListValue("");
            }}> {pulseT("Add")} </Button>
          </div>
          <p className="small muted" style={{ marginBottom: 0 }}>
             {pulseT("Trusted IPs skip bot checks. Allowed origins limit which sites may send data for this website.")}
</p>
        </section>
      </div>
      <section className="card" style={card} aria-label={pulseT("Tracker controls")}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Tracker controls")} </h2>
        <div style={{ ...rowFlex, marginBottom: 12 }}>
          {["buttonClicks", "formInteractions", "copiedText", "inputChanges",
            "declarativeEvents", "hashRoutes", "visitorOptOut", "firstPartyProxy"]
            .map((key) => <span key={key}>{toggle(tracker, key, saveTracker)}</span>)}
        </div>
        <div style={rowFlex}>
          <Field label={pulseT("Skip paths (one pattern per line)")} grow>
            <textarea className="input" rows={3} value={text(tracker.skipPaths, "")}
              placeholder={"/admin/*\n/health"}
              onChange={(e) => setTracker({ ...tracker, skipPaths: e.target.value })} />
          </Field>
          <Field label={pulseT("Mask paths (one pattern per line)")} grow>
            <textarea className="input" rows={3} value={text(tracker.maskPaths, "")}
              placeholder={"/users/*/settings"}
              onChange={(e) => setTracker({ ...tracker, maskPaths: e.target.value })} />
          </Field>
        </div>
        <div style={{ ...rowFlex, marginTop: 12 }}>
          <Field label={pulseT("Query string")}>
            <CustomSelect label={pulseT("Query string handling")} value={text(tracker.queryString, "strip")}
              options={[
                { value: "strip", label: pulseT("Strip all parameters") },
                { value: "allowlist", label: pulseT("Keep listed parameters") },
                { value: "keep", label: pulseT("Keep all parameters") },
              ]}
              onChange={(v) => setTracker({ ...tracker, queryString: v })} />
          </Field>
          <Field label={pulseT("Pageview debounce (ms)")}>
            <input className="input" inputMode="numeric" value={text(tracker.debounceMs, "500")}
              onChange={(e) => setTracker({ ...tracker, debounceMs: e.target.value })} />
          </Field>
          <Field label={pulseT("Instance namespace")}>
            <input className="input" value={text(tracker.namespace, "")} placeholder="pulse"
              onChange={(e) => setTracker({ ...tracker, namespace: e.target.value })} />
          </Field>
          <Button variant="primary" onClick={() => {
            const debounce = Number(tracker.debounceMs ?? 500);
            if (!Number.isFinite(debounce) || debounce < 0) {
              setNotice(pulseT("Pageview debounce needs to be a number of milliseconds, 0 or more. Nothing was saved."));
              return;
            }
            saveTracker({ ...tracker, debounceMs: debounce });
          }}> {pulseT("Save tracker settings")} </Button>
        </div>
        <p className="small muted" style={{ marginBottom: 0 }}>
           {pulseT("Patterns accept * wildcards and regular expressions. Form interaction capture never sends field values. A namespace lets two tracker instances run on one page without sharing storage.")}
</p>
      </section>
    </>
  );
}

/* ---------------- Feature flags ---------------- */

function FlagsPanel({ websiteId }: { websiteId: string }) {
  const flags = useGapsList(websiteId, "flags");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({ key: "", name: "", rollout: "10", variants: "on, off", targeting: "" });
  const [evalKey, setEvalKey] = useState("");
  const [evalUser, setEvalUser] = useState("");
  const [evalResult, setEvalResult] = useState("");

  return (
    <>
      <Notice text={notice} />
      <section className="card" style={card} aria-label={pulseT("Feature flags")}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Feature flags")} </h2>
        <DataTable rows={flags.rows} error={flags.error} onRetry={flags.reload} emptyTitle={pulseT("No feature flags yet")}
          emptyHint="Create a flag below. Rollout is the share of visitors who get the on variant."
          columns={[
            { key: "key", label: pulseT("Key") }, { key: "name", label: pulseT("Name") },
            { key: "rollout", label: pulseT("Rollout"), format: (v) => `${num(v)}%` },
            { key: "exposures", label: pulseT("Exposures"), format: (v) => formatNumber(num(v)) },
            { key: "confidence", label: pulseT("Confidence"), format: (v) => v === undefined ? "-" : `${num(v)}%` },
            { key: "enabled", label: pulseT("Enabled") },
          ]} />
      </section>
      <div className="grid-2" style={card}>
        <section className="card" aria-label={pulseT("Create flag")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Create a flag")} </h2>
          <div style={{ display: "grid", gap: 12 }}>
            <Field label={pulseT("Key")}><input className="input" value={form.key} placeholder={pulseT("new-checkout")}
              onChange={(e) => setForm({ ...form, key: e.target.value })} /></Field>
            <Field label={pulseT("Name")}><input className="input" value={form.name} placeholder={pulseT("New checkout")}
              onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <div style={rowFlex}>
              <Field label={pulseT("Rollout percent")}>
                <input className="input" inputMode="numeric" value={form.rollout}
                  onChange={(e) => setForm({ ...form, rollout: e.target.value })} />
              </Field>
              <Field label={pulseT("Variants (comma separated)")} grow>
                <input className="input" value={form.variants}
                  onChange={(e) => setForm({ ...form, variants: e.target.value })} />
              </Field>
            </div>
            <Field label={pulseT("Targeting (optional, for example country=DE or plan=pro)")}>
              <input className="input" value={form.targeting}
                onChange={(e) => setForm({ ...form, targeting: e.target.value })} />
            </Field>
            <div>
              <Button variant="primary" onClick={async () => {
                if (!form.key.trim()) { setNotice(pulseT("Give the flag a key first.")); return; }
                const rollout = Number(form.rollout);
                if (!Number.isFinite(rollout) || rollout < 0 || rollout > 100) {
                  setNotice(pulseT("Rollout percent needs to be a number from 0 to 100. Nothing was saved."));
                  return;
                }
                const ok = await postForm(websiteId, "flags", {
                  key: form.key.trim(), name: form.name.trim() || form.key.trim(),
                  rollout,
                  variants: form.variants.split(",").map((v) => v.trim()).filter(Boolean),
                  targeting: form.targeting.trim(),
                }, setNotice, "Flag created.");
                if (ok) { setForm({ key: "", name: "", rollout: "10", variants: "on, off", targeting: "" }); flags.reload(); }
              }}> {pulseT("Create flag")} </Button>
            </div>
          </div>
        </section>
        <section className="card" aria-label={pulseT("Evaluate flag")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Test an evaluation")} </h2>
          <p className="small muted">
             {pulseT("Server-side evaluation for one visitor id. The same id always lands in the same bucket.")}
</p>
          <div style={{ display: "grid", gap: 12 }}>
            <Field label={pulseT("Flag key")}><input className="input" value={evalKey}
              onChange={(e) => setEvalKey(e.target.value)} /></Field>
            <Field label={pulseT("Visitor id")}><input className="input" value={evalUser}
              onChange={(e) => setEvalUser(e.target.value)} /></Field>
            <div>
              <Button variant="outline" onClick={async () => {
                try {
                  const data = await gapsFetch<Row>(websiteId, "flags/evaluate", {
                    method: "POST",
                    body: JSON.stringify({ key: evalKey.trim(), visitorId: evalUser.trim() }),
                  });
                  setEvalResult(`Variant: ${text(data.variant ?? data.value)} (bucket ${text(data.bucket)})`);
                } catch (err) {
                  setEvalResult(`Evaluation failed: ${errorText(err)}. Check the flag key exists.`);
                }
              }}> {pulseT("Evaluate")} </Button>
            </div>
            {evalResult && <p className="small" role="status" style={{ margin: 0 }}>{evalResult}</p>}
          </div>
        </section>
      </div>
    </>
  );
}

/* ---------------- Groups ---------------- */

function GroupsPanel({ websiteId }: { websiteId: string }) {
  const groups = useGapsList(websiteId, "groups");
  const heavy = useGapsList(websiteId, "groups/heavy-users");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({ type: "company", name: "", properties: "" });
  const [assign, setAssign] = useState({ groupId: "", visitorId: "" });
  const [counter, setCounter] = useState({ visitorId: "", property: "", delta: "1" });

  return (
    <>
      <Notice text={notice} />
      <section className="card" style={card} aria-label={pulseT("Groups")}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Groups")} </h2>
        <DataTable rows={groups.rows} error={groups.error} onRetry={groups.reload} emptyTitle={pulseT("No groups yet")}
          emptyHint="Groups collect visitors under a company, team or account so reports can filter by them."
          columns={[
            { key: "name", label: pulseT("Name") }, { key: "type", label: pulseT("Type") },
            { key: "members", label: pulseT("Members"), format: (v) => formatNumber(num(v)) },
            { key: "sessions", label: pulseT("Sessions"), format: (v) => formatNumber(num(v)) },
            { key: "properties", label: pulseT("Properties"), format: (v) => typeof v === "object" && v ? JSON.stringify(v) : text(v) },
          ]} />
      </section>
      <div className="grid-3" style={card}>
        <section className="card" aria-label={pulseT("Create group")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Create a group")} </h2>
          <div style={{ display: "grid", gap: 12 }}>
            <Field label={pulseT("Type")}>
              <CustomSelect label={pulseT("Group type")} value={form.type}
                options={[
                  { value: "company", label: pulseT("Company") }, { value: "team", label: pulseT("Team") },
                  { value: "account", label: pulseT("Account") }, { value: "other", label: pulseT("Other") },
                ]}
                onChange={(v) => setForm({ ...form, type: v })} />
            </Field>
            <Field label={pulseT("Name")}><input className="input" value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label={pulseT("Properties (key=value, comma separated)")}>
              <input className="input" value={form.properties} placeholder={pulseT("plan=pro, seats=12")}
                onChange={(e) => setForm({ ...form, properties: e.target.value })} />
            </Field>
            <div><Button variant="primary" onClick={async () => {
              if (!form.name.trim()) { setNotice(pulseT("Give the group a name first.")); return; }
              const properties: Row = {};
              form.properties.split(",").forEach((pair) => {
                const [k, ...rest] = pair.split("=");
                if (k?.trim()) properties[k.trim()] = rest.join("=").trim();
              });
              const ok = await postForm(websiteId, "groups",
                { type: form.type, name: form.name.trim(), properties }, setNotice, "Group created.");
              if (ok) { setForm({ type: "company", name: "", properties: "" }); groups.reload(); }
            }}> {pulseT("Create group")} </Button></div>
          </div>
        </section>
        <section className="card" aria-label={pulseT("Assign member")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Assign a visitor")} </h2>
          <div style={{ display: "grid", gap: 12 }}>
            <Field label={pulseT("Group")}>
              <CustomSelect label={pulseT("Group")} value={assign.groupId}
                options={[{ value: "", label: pulseT("Choose a group") },
                  ...groups.rows.map((g) => ({ value: text(g.id, ""), label: text(g.name) }))]}
                onChange={(v) => setAssign({ ...assign, groupId: v })} />
            </Field>
            <Field label={pulseT("Visitor id")}><input className="input" value={assign.visitorId}
              onChange={(e) => setAssign({ ...assign, visitorId: e.target.value })} /></Field>
            <div><Button variant="outline" onClick={async () => {
              if (!assign.groupId || !assign.visitorId.trim()) { setNotice(pulseT("Pick a group and a visitor id.")); return; }
              const ok = await postForm(websiteId, `groups/${assign.groupId}/members`,
                { visitorId: assign.visitorId.trim() }, setNotice, "Visitor assigned.");
              if (ok) groups.reload();
            }}> {pulseT("Assign")} </Button></div>
          </div>
          <h2 style={{ fontSize: 16 }}> {pulseT("Profile counters")} </h2>
          <div style={{ display: "grid", gap: 12 }}>
            <Field label={pulseT("Visitor id")}><input className="input" value={counter.visitorId}
              onChange={(e) => setCounter({ ...counter, visitorId: e.target.value })} /></Field>
            <div style={rowFlex}>
              <Field label={pulseT("Property")} grow><input className="input" value={counter.property}
                placeholder={pulseT("logins")} onChange={(e) => setCounter({ ...counter, property: e.target.value })} /></Field>
              <Field label={pulseT("Change")}><input className="input" inputMode="numeric" value={counter.delta}
                onChange={(e) => setCounter({ ...counter, delta: e.target.value })} /></Field>
            </div>
            <div><Button variant="outline" onClick={async () => {
              if (!counter.visitorId.trim() || !counter.property.trim()) { setNotice(pulseT("Visitor id and property are needed.")); return; }
              if (!Number.isInteger(Number(counter.delta)) || counter.delta.trim() === "") {
                setNotice(pulseT("Counter change needs to be a whole number, for example 1 or -1. Nothing was saved."));
                return;
              }
              await postForm(websiteId, "groups/counters", {
                visitorId: counter.visitorId.trim(), property: counter.property.trim(),
                delta: Number(counter.delta),
              }, setNotice, "Counter updated.");
            }}> {pulseT("Apply counter change")} </Button></div>
          </div>
        </section>
        <section className="card" aria-label={pulseT("Heavy users")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Heavy users")} </h2>
          <DataTable rows={heavy.rows} error={heavy.error} onRetry={heavy.reload} emptyTitle={pulseT("No heavy users in this range")}
            emptyHint="Visitors with the most sessions and events appear here once data arrives."
            columns={[
              { key: "name", label: pulseT("Visitor"), format: (v, r) => text(v ?? r.visitorId) },
              { key: "sessions", label: pulseT("Sessions"), format: (v) => formatNumber(num(v)) },
              { key: "events", label: pulseT("Events"), format: (v) => formatNumber(num(v)) },
            ]} />
        </section>
      </div>
    </>
  );
}

/* ---------------- Report builder ---------------- */

const SERIES_COLORS = ["var(--chart-primary)", "var(--chart-secondary)", "#0ea5e9", "#14b8a6", "#f59e0b", "#ec4899", "#22c55e",
  "#8b5cf6", "#ef4444", "#06b6d4", "#84cc16", "#f97316", "#6366f1", "#a855f7"];
const METRIC_TYPES = [
  { value: "path", label: "Pages" }, { value: "referrer", label: "Referrers" },
  { value: "browser", label: "Browsers" }, { value: "os", label: "Operating systems" },
  { value: "device", label: "Devices" }, { value: "country", label: "Countries" },
  { value: "event", label: "Events" }, { value: "channel", label: "Channels" },
];
type SeriesDef = { id: number; metric: string; days: string; hidden: boolean };
type SeriesData = { def: SeriesDef; label: string; points: { x: string; y: number }[] };

/* Formula evaluator: numbers, series letters A to Z, + - * / and brackets.
   Written as a small recursive descent parser so no eval is involved. */
function evalFormula(formula: string, values: Record<string, number>): number | null {
  let pos = 0;
  const peek = () => formula[pos];
  const skip = () => { while (formula[pos] === " ") pos += 1; };
  function expr(): number | null {
    let left = term();
    if (left === null) return null;
    for (;;) {
      skip();
      if (peek() === "+" || peek() === "-") {
        const op = formula[pos]; pos += 1;
        const right = term();
        if (right === null) return null;
        left = op === "+" ? left + right : left - right;
      } else return left;
    }
  }
  function term(): number | null {
    let left = factor();
    if (left === null) return null;
    for (;;) {
      skip();
      if (peek() === "*" || peek() === "/") {
        const op = formula[pos]; pos += 1;
        const right = factor();
        if (right === null) return null;
        left = op === "*" ? left * right : right === 0 ? 0 : left / right;
      } else return left;
    }
  }
  function factor(): number | null {
    skip();
    const ch = peek();
    if (ch === "(") {
      pos += 1;
      const inner = expr();
      skip();
      if (peek() !== ")") return null;
      pos += 1;
      return inner;
    }
    if (ch === "-") { pos += 1; const v = factor(); return v === null ? null : -v; }
    if (ch && /[A-Z]/.test(ch)) { pos += 1; return values[ch] ?? 0; }
    const match = /^[0-9]*\.?[0-9]+/.exec(formula.slice(pos));
    if (!match) return null;
    pos += match[0].length;
    return Number(match[0]);
  }
  const result = expr();
  skip();
  return result === null || pos < formula.length ? null : result;
}

function ZoomChart({ series, formula }: { series: SeriesData[]; formula: string }) {
  const [domain, setDomain] = useState<[number, number] | null>(null);
  const [drag, setDrag] = useState<[number, number] | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const labels = useMemo(() => {
    const all = new Set<string>();
    series.forEach((s) => s.points.forEach((p) => all.add(p.x)));
    return [...all].sort();
  }, [series]);
  const visible = domain ? labels.slice(domain[0], domain[1] + 1) : labels;
  const lines = series.filter((s) => !s.def.hidden).map((s, i) => ({
    color: SERIES_COLORS[i % SERIES_COLORS.length],
    values: visible.map((x) => s.points.find((p) => p.x === x)?.y ?? 0),
  }));
  if (formula.trim()) {
    const values = visible.map((x) => {
      const map: Record<string, number> = {};
      series.forEach((s, i) => {
        map[String.fromCharCode(65 + i)] = s.points.find((p) => p.x === x)?.y ?? 0;
      });
      return evalFormula(formula.toUpperCase(), map) ?? 0;
    });
    lines.push({ color: "#111827", values });
  }
  const max = Math.max(1, ...lines.flatMap((l) => l.values));
  const W = 720; const H = 220; const PAD = 28;
  const px = (i: number) => PAD + (visible.length <= 1 ? 0 : (i / (visible.length - 1)) * (W - PAD * 2));
  const py = (v: number) => H - PAD - (v / max) * (H - PAD * 2);
  const indexAt = (clientX: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || visible.length === 0) return 0;
    const ratio = ((clientX - rect.left) / rect.width) * W;
    const i = Math.round(((ratio - PAD) / (W - PAD * 2)) * (visible.length - 1));
    return Math.min(visible.length - 1, Math.max(0, i));
  };
  if (labels.length === 0) {
    return <Empty title={pulseT("No series data yet")} hint={pulseT("Add a series above. Points come from the existing metrics endpoints.")} />;
  }
  return (
    <div>
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={pulseT("Report chart. Drag to zoom, double click to reset.")}
        style={{ width: "100%", height: "auto", touchAction: "none", cursor: "crosshair" }}
        onPointerDown={(e) => setDrag([indexAt(e.clientX), indexAt(e.clientX)])}
        onPointerMove={(e) => { if (drag) setDrag([drag[0], indexAt(e.clientX)]); }}
        onPointerUp={() => {
          if (drag && Math.abs(drag[1] - drag[0]) > 1) {
            const base = domain ? domain[0] : 0;
            setDomain([base + Math.min(...drag), base + Math.max(...drag)]);
          }
          setDrag(null);
        }}
        onDoubleClick={() => setDomain(null)}>
        <line x1={PAD} y1={H - PAD} x2={W - PAD} y2={H - PAD} stroke="var(--border)" />
        <text x={4} y={py(max) + 4} fontSize={11} fill="var(--muted)">{formatNumber(Math.round(max))}</text>
        {lines.map((line, li) => (
          <polyline key={li} fill="none" stroke={line.color} strokeWidth={2}
            points={line.values.map((v, i) => `${px(i)},${py(v)}`).join(" ")} />
        ))}
        {drag && (
          <rect x={px(Math.min(...drag))} y={PAD / 2}
            width={Math.abs(px(drag[1]) - px(drag[0]))} height={H - PAD}
            fill="var(--primary)" opacity={0.12} />
        )}
        <text x={PAD} y={H - 8} fontSize={11} fill="var(--muted)">{visible[0] || ""}</text>
        <text x={W - PAD} y={H - 8} fontSize={11} fill="var(--muted)" textAnchor="end">
          {visible[visible.length - 1] || ""}
        </text>
      </svg>
      <p className="small muted" style={{ margin: 0 }}>
         {pulseT("Drag across the chart to zoom into a range. Double click to reset.")}
{domain ? pulseT(" Showing {0} of {1} points.", [visible.length, labels.length]) : ""}
      </p>
    </div>
  );
}

function Histogram({ values }: { values: number[] }) {
  if (values.length === 0) {
    return <Empty title={pulseT("Nothing to distribute yet")} hint={pulseT("The histogram buckets daily pageviews from the current range.")} />;
  }
  const buckets = 8;
  const max = Math.max(...values);
  const width = Math.max(1, Math.ceil((max + 1) / buckets));
  const counts = Array.from({ length: buckets }, (_, i) =>
    values.filter((v) => v >= i * width && v < (i + 1) * width).length);
  const peak = Math.max(1, ...counts);
  return (
    <div role="img" aria-label={pulseT("Histogram of daily pageviews")}
      style={{ display: "flex", gap: 6, alignItems: "flex-end", height: 140 }}>
      {counts.map((count, i) => (
        <div key={i} style={{ flex: 1, textAlign: "center" }}>
          <div className="small muted">{count || ""}</div>
          <div style={{
            height: `${(count / peak) * 96}px`, minHeight: count ? 4 : 0,
            background: "var(--primary)", borderRadius: "4px 4px 0 0",
          }} />
          <div className="small muted">{i * width}+</div>
        </div>
      ))}
    </div>
  );
}

function SankeyFlow({ websiteId, days }: { websiteId: string; days: string }) {
  const [paths, setPaths] = useState<{ labels: string[]; visits: number }[]>([]);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    api<{ paths: { labels: string[]; visits: number }[] }>(
      `/api/websites/${websiteId}/journeys?${rangeQuery(days)}`)
      .then((d) => { setPaths(d.paths || []); setError(""); })
      .catch((err) => setError(pulseT("Flows could not be loaded: {0}", [errorText(err)])));
  }, [websiteId, days, reloadKey]);
  if (error) return <LoadError error={error} onRetry={() => setReloadKey((n) => n + 1)} />;
  const steps = Math.min(5, Math.max(0, ...paths.map((p) => p.labels.length)));
  if (steps < 2 || paths.length === 0) {
    return <Empty title={pulseT("No flows in this range")} hint={pulseT("Page to page flows appear here once visitors move through more than one page.")} />;
  }
  const columns = Array.from({ length: steps }, (_, step) => {
    const totals = new Map<string, number>();
    paths.forEach((p) => {
      if (p.labels[step]) totals.set(p.labels[step], (totals.get(p.labels[step]) || 0) + p.visits);
    });
    return [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  });
  const peak = Math.max(1, ...columns.flatMap((c) => c.map(([, v]) => v)));
  return (
    <div style={{ display: "flex", gap: 18, overflowX: "auto", paddingBottom: 4 }}
      role="img" aria-label={pulseT("Visitor flow by step")}>
      {columns.map((column, step) => (
        <div key={step} style={{ minWidth: 150, flex: 1 }}>
          <p className="small muted" style={{ marginTop: 0 }}> {pulseT("Step")} {step + 1}</p>
          {column.map(([label, visits], i) => (
            <div key={label} style={{ marginBottom: 8 }}>
              <div style={{
                height: Math.max(10, (visits / peak) * 56), borderRadius: 4,
                background: SERIES_COLORS[(step + i) % SERIES_COLORS.length], opacity: 0.85,
              }} />
              <div className="small" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {label} · {formatNumber(visits)}
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function SqlExplorer({ websiteId }: { websiteId: string }) {
  const [sql, setSql] = useState("SELECT path, count(*) AS views FROM pageviews GROUP BY path ORDER BY views DESC LIMIT 20");
  const [rows, setRows] = useState<Row[]>([]);
  const [notice, setNotice] = useState("");
  const [plain, setPlain] = useState("");
  const columns = rows.length ? Object.keys(rows[0]).map((key) => ({ key, label: key })) : [];
  return (
    <section className="card" style={card} aria-label={pulseT("SQL explorer")}>
      <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("SQL explorer")} </h2>
      <p className="small muted"> {pulseT("Read-only and scoped to this website. Results are capped by row count and run time on the server.")} </p>
      <div style={{ ...rowFlex, marginBottom: 12 }}>
        <Field label={pulseT("Describe it in plain words")} grow>
          <input className="input" value={plain} placeholder={pulseT("Top pages last week")}
            onChange={(e) => setPlain(e.target.value)} />
        </Field>
        <Button variant="outline" onClick={async () => {
          try {
            const data = await gapsFetch<Row>(websiteId, "sql/generate", {
              method: "POST", body: JSON.stringify({ prompt: plain }),
            });
            if (data?.sql) { setSql(String(data.sql)); setNotice(pulseT("Query drafted. Check it before running.")); }
            else setNotice(pulseT("No query came back for that description."));
          } catch (err) {
            setNotice(pulseT("No query was drafted: {0}", [errorText(err)]));
          }
        }}> {pulseT("Draft SQL")} </Button>
      </div>
      <Field label={pulseT("Query")}>
        <textarea className="input" rows={4} value={sql} spellCheck={false}
          style={{ fontFamily: "ui-monospace, monospace", fontSize: 13 }}
          onChange={(e) => setSql(e.target.value)} />
      </Field>
      <div style={{ ...rowFlex, marginTop: 12 }}>
        <Button variant="primary" onClick={async () => {
          try {
            const data = await gapsFetch<unknown>(websiteId, "sql", {
              method: "POST", body: JSON.stringify({ sql }),
            });
            const result = asRows(data);
            setRows(result);
            setNotice(pulseT("{0} rows returned.", [result.length]));
          } catch (err) {
            setRows([]);
            setNotice(pulseT("The query did not run: {0}. Only read-only queries are accepted.", [errorText(err)]));
          }
        }}> {pulseT("Run query")} </Button>
        {rows.length > 0 && (
          <Button variant="quiet" onClick={() => {
            const csv = [columns.map((c) => c.key).join(","),
              ...rows.map((r) => columns.map((c) => JSON.stringify(text(r[c.key], ""))).join(","))].join("\n");
            const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
            const a = document.createElement("a");
            a.href = url; a.download = "pulse-sql.csv"; a.click();
            URL.revokeObjectURL(url);
          }}> {pulseT("Download CSV")} </Button>
        )}
      </div>
      <Notice text={notice} />
      <DataTable rows={rows} columns={columns} emptyTitle={pulseT("No results yet")}
        emptyHint="Run a query and its rows appear here." />
    </section>
  );
}

function ReportBuilderPanel({ websiteId, days }: { websiteId: string; days: string }) {
  const [defs, setDefs] = useState<SeriesDef[]>([{ id: 1, metric: "path", days, hidden: false }]);
  const [data, setData] = useState<SeriesData[]>([]);
  const [formula, setFormula] = useState("");
  const [view, setView] = useState("chart");
  const [daily, setDaily] = useState<number[]>([]);
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const nextId = useRef(2);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const loaded: SeriesData[] = [];
      for (const def of defs) {
        let rows: { x: string; y: number }[] = [];
        try {
          rows = await api<{ x: string; y: number }[]>(
            `/api/websites/${websiteId}/metrics?${rangeQuery(def.days)}&type=${def.metric}&limit=26`);
        } catch (err) {
          if (!cancelled) setLoadError(`A report series could not be loaded: ${errorText(err)}`);
        }
        loaded.push({
          def,
          label: METRIC_TYPES.find((m) => m.value === def.metric)?.label || def.metric,
          points: rows.map((r) => ({ x: String(r.x), y: num(r.y) })),
        });
      }
      if (!cancelled) setData(loaded);
    })();
    return () => { cancelled = true; };
  }, [websiteId, defs, reloadKey]);

  useEffect(() => {
    api<{ x: string; y: number }[]>(`/api/websites/${websiteId}/pageviews?${rangeQuery(days)}`)
      .then((rows) => setDaily(rows.map((r) => num(r.y))))
      .catch((err) => setLoadError(`Daily pageviews could not be loaded: ${errorText(err)}`));
  }, [websiteId, days, reloadKey]);

  const formulaCheck = formula.trim()
    ? evalFormula(formula.toUpperCase(), Object.fromEntries(
      data.map((s, i) => [String.fromCharCode(65 + i), s.points.reduce((sum, p) => sum + p.y, 0)])))
    : null;

  return (
    <>
      <LoadError error={loadError} onRetry={() => { setLoadError(""); setReloadKey((n) => n + 1); }} />
      <section className="card" style={card} aria-label={pulseT("Report builder")}>
        <div style={{ ...rowFlex, justifyContent: "space-between", marginBottom: 12 }}>
          <h2 style={{ fontSize: 16, margin: 0 }}> {pulseT("Report builder")} </h2>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <CustomSelect label={pulseT("Tile view")} value={view}
              options={[{ value: "chart", label: pulseT("Chart") }, { value: "table", label: pulseT("Table") }]}
              onChange={setView} />
            <Button variant="outline" disabled={defs.length >= 26}
              title={defs.length >= 26 ? "26 series is the limit for one report" : undefined} onClick={() => {
              setDefs([...defs, { id: nextId.current, metric: "referrer", days, hidden: false }]);
              nextId.current += 1;
            }}> {pulseT("Add series (")} {defs.length}/26)</Button>
          </div>
        </div>
        <div style={{ display: "grid", gap: 8, marginBottom: 12 }}>
          {defs.map((def, i) => (
            <div key={def.id} style={rowFlex}>
              <span aria-hidden style={{
                width: 12, height: 12, borderRadius: 3, flexShrink: 0,
                background: SERIES_COLORS[i % SERIES_COLORS.length],
              }} />
              <strong className="small">{String.fromCharCode(65 + i)}</strong>
              <CustomSelect label={`Series ${String.fromCharCode(65 + i)} metric`} value={def.metric}
                options={pulseOptions(METRIC_TYPES)}
                onChange={(v) => setDefs(defs.map((d) => d.id === def.id ? { ...d, metric: v } : d))} />
              <CustomSelect label={pulseT("Series date range")} value={def.days}
                options={[
                  { value: "7", label: pulseT("Tile: last 7 days") },
                  { value: "30", label: pulseT("Tile: last 30 days") },
                  { value: "90", label: pulseT("Tile: last 90 days") },
                  { value: "365", label: pulseT("Tile: last year") },
                ]}
                onChange={(v) => setDefs(defs.map((d) => d.id === def.id ? { ...d, days: v } : d))} />
              <Toggle label={pulseT("Hide source")} checked={def.hidden}
                onChange={(v) => setDefs(defs.map((d) => d.id === def.id ? { ...d, hidden: v } : d))} />
              {defs.length > 1 && (
                <Button variant="quiet" size="sm"
                  onClick={() => setDefs(defs.filter((d) => d.id !== def.id))}> {pulseT("Remove")} </Button>
              )}
            </div>
          ))}
        </div>
        <div style={{ ...rowFlex, marginBottom: 12 }}>
          <Field label={pulseT("Formula series (letters refer to series above)")} grow>
            <input className="input" value={formula} placeholder={pulseT("A / B * 100")}
              onChange={(e) => setFormula(e.target.value)} />
          </Field>
          {formula.trim() && (
            <p className="small" role="status" style={{ margin: 0 }}>
              {formulaCheck === null ? pulseT("That formula does not parse.")
                : pulseT("Total across range: {0}", [formatNumber(Math.round(formulaCheck * 100) / 100)])}
            </p>
          )}
        </div>
        {view === "chart" ? <ZoomChart series={data} formula={formula} /> : (
          <DataTable
            rows={data.flatMap((s, i) => s.points.map((p) => ({
              id: `${s.def.id}-${p.x}`, series: `${String.fromCharCode(65 + i)} ${s.label}`,
              label: p.x, value: p.y,
            })))}
            columns={[
              { key: "series", label: pulseT("Series") }, { key: "label", label: pulseT("Label") },
              { key: "value", label: pulseT("Value"), format: (v) => formatNumber(num(v)) },
            ]}
            emptyTitle={pulseT("No rows yet")} emptyHint="Series values appear here as a table." />
        )}
      </section>
      <div className="grid-2" style={card}>
        <section className="card" aria-label={pulseT("Distribution")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Daily pageviews distribution")} </h2>
          <Histogram values={daily} />
        </section>
        <section className="card" aria-label={pulseT("Visitor flow")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Visitor flow")} </h2>
          <SankeyFlow websiteId={websiteId} days={days} />
        </section>
      </div>
      <SqlExplorer websiteId={websiteId} />
    </>
  );
}

/* ---------------- Importers ---------------- */

function ImportersPanel({ websiteId }: { websiteId: string }) {
  const history = useGapsList(websiteId, "imports");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({ source: "mixpanel", apiKey: "", projectId: "", from: "", to: "" });
  const [bulk, setBulk] = useState("");

  return (
    <>
      <Notice text={notice} />
      <div className="grid-2" style={card}>
        <section className="card" aria-label={pulseT("Start an import")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Import history from another tool")} </h2>
          <div style={{ display: "grid", gap: 12 }}>
            <Field label={pulseT("Source")}>
              <CustomSelect label={pulseT("Import source")} value={form.source}
                options={[
                  { value: "mixpanel", label: pulseT("Mixpanel") },
                  { value: "amplitude", label: pulseT("Amplitude") },
                  { value: "simple-analytics", label: pulseT("Simple Analytics") },
                  { value: "fathom", label: pulseT("Fathom") },
                ]}
                onChange={(v) => setForm({ ...form, source: v })} />
            </Field>
            <Field label={pulseT("API key or token")}>
              <input className="input" type="password" autoComplete="off" value={form.apiKey}
                onChange={(e) => setForm({ ...form, apiKey: e.target.value })} />
            </Field>
            <Field label={pulseT("Project or site id")}>
              <input className="input" value={form.projectId}
                onChange={(e) => setForm({ ...form, projectId: e.target.value })} />
            </Field>
            <div style={rowFlex}>
              <Field label={pulseT("From")} grow>
                <DayPicker label={pulseT("Import from date")}
                  value={form.from ? new Date(`${form.from}T00:00:00`) : new Date()}
                  onChange={(d) => setForm({ ...form, from: d.toISOString().slice(0, 10) })} />
                <p className="small muted" style={{ margin: "6px 0 0" }}>
                  {form.from ? pulseT("From {0}", [form.from]) : pulseT("Pick the first day to import.")}
                </p>
              </Field>
              <Field label={pulseT("To")} grow>
                <DayPicker label={pulseT("Import to date")}
                  value={form.to ? new Date(`${form.to}T00:00:00`) : new Date()}
                  onChange={(d) => setForm({ ...form, to: d.toISOString().slice(0, 10) })} />
                <p className="small muted" style={{ margin: "6px 0 0" }}>
                  {form.to ? pulseT("To {0}", [form.to]) : pulseT("Pick the last day to import.")}
                </p>
              </Field>
            </div>
            <div><Button variant="primary" onClick={async () => {
              if (!form.apiKey.trim()) { setNotice(pulseT("An API key from the source tool is needed.")); return; }
              if (form.from && form.to && form.from > form.to) {
                setNotice(pulseT("The From date is after the To date. Swap them and try again."));
                return;
              }
              const ok = await postForm(websiteId, "imports", { ...form }, setNotice,
                "Import started. Progress shows in the history.");
              if (ok) { setForm({ ...form, apiKey: "" }); history.reload(); }
            }}> {pulseT("Start import")} </Button></div>
            <p className="small muted" style={{ margin: 0 }}>
               {pulseT("The key is sent to your own server only and is not shown again.")}
</p>
          </div>
        </section>
        <section className="card" aria-label={pulseT("Bulk event import")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Bulk historical events")} </h2>
          <p className="small muted">
             {pulseT("Paste JSON lines, one event per line, with name and timestamp fields. Imported events keep their original dates.")}
</p>
          <Field label={pulseT("Events (JSON lines)")}>
            <textarea className="input" rows={6} value={bulk} spellCheck={false}
              placeholder={'{"name":"signup","timestamp":"2025-06-01T10:00:00Z"}'}
              style={{ fontFamily: "ui-monospace, monospace", fontSize: 13 }}
              onChange={(e) => setBulk(e.target.value)} />
          </Field>
          <div style={{ marginTop: 12 }}>
            <Button variant="outline" onClick={async () => {
              const lines = bulk.split("\n").map((l) => l.trim()).filter(Boolean);
              let events: Row[] = [];
              try { events = lines.map((l) => JSON.parse(l) as Row); }
              catch { setNotice(pulseT("One of those lines is not valid JSON.")); return; }
              if (events.length === 0) { setNotice(pulseT("Paste at least one event line.")); return; }
              const ok = await postForm(websiteId, "imports/bulk", { events }, setNotice,
                `${events.length} events sent for import.`);
              if (ok) { setBulk(""); history.reload(); }
            }}> {pulseT("Import events")} </Button>
          </div>
        </section>
      </div>
      <section className="card" style={card} aria-label={pulseT("Import history")}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Import history")} </h2>
        {history.error ? (
          <LoadError error={history.error} onRetry={history.reload} />
        ) : history.rows.length === 0 ? (
          <Empty title={pulseT("No imports yet")} hint={pulseT("Finished and failed imports are listed here with counts and a retry.")} />
        ) : (
          <div className="table-wrap" style={{ overflowX: "auto" }}>
            <table className="data-table" style={{ width: "100%" }}>
              <thead><tr><th> {pulseT("Source")} </th><th> {pulseT("Status")} </th><th> {pulseT("Imported")} </th><th> {pulseT("Skipped")} </th><th> {pulseT("Started")} </th><th /></tr></thead>
              <tbody>
                {history.rows.map((r, i) => (
                  <tr key={text(r.id, String(i))}>
                    <td>{text(r.source)}</td><td>{text(r.status)}</td>
                    <td>{formatNumber(num(r.imported ?? r.count))}</td>
                    <td>{formatNumber(num(r.skipped))}</td>
                    <td>{r.createdAt ? formatDateTime(String(r.createdAt)) : "-"}</td>
                    <td>{text(r.status, "") === "failed" && (
                      <Button variant="quiet" size="sm" onClick={async () => {
                        await postForm(websiteId, `imports/${text(r.id, "")}/retry`, {},
                          setNotice, "Retry started.");
                        history.reload();
                      }}> {pulseT("Retry")} </Button>
                    )}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

/* ---------------- Notification rules ---------------- */

const CHANNEL_LABELS: Record<string, string> = {
  webhook: "Webhook", slack: "Slack", discord: "Discord",
  telegram: "Telegram", email: "Email", webpush: "Web push",
};

function urlBase64ToUint8Array(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = base64url.replace(/-/g, "+").replace(/_/g, "/")
    .padEnd(Math.ceil(base64url.length / 4) * 4, "=");
  const raw = window.atob(padded);
  return Uint8Array.from(raw, (ch) => ch.charCodeAt(0));
}

function NotificationsPanel({ websiteId }: { websiteId: string }) {
  const rules = useGapsList(websiteId, "notifications/rules");
  const history = useGapsList(websiteId, "notifications/history");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({
    name: "", kind: "event", trigger: "", channel: "webhook", target: "",
    secret: "", template: "{{event}} happened on {{website}} ({{path}})",
    headers: "", transform: "",
  });
  const [pushKey, setPushKey] = useState<{ configured: boolean; publicKey: string | null } | null>(null);
  const [pushSupported, setPushSupported] = useState<boolean | null>(null);
  const [permission, setPermission] = useState<string>("");
  const [subscribedEndpoint, setSubscribedEndpoint] = useState("");
  const [busy, setBusy] = useState("");

  useEffect(() => {
    gapsFetch<{ configured: boolean; publicKey: string | null }>(
      websiteId, "notifications/push-public-key",
    ).then((data) => setPushKey(data || { configured: false, publicKey: null }))
      .catch((err) => {
        setPushKey({ configured: false, publicKey: null });
        setNotice(pulseT("Web push setup could not be checked: {0}", [errorText(err)]));
      });
    const supported = "serviceWorker" in navigator
      && "PushManager" in window && "Notification" in window;
    setPushSupported(supported);
    if (!supported) return;
    setPermission(Notification.permission);
    navigator.serviceWorker.getRegistration("/")
      .then((registration) => registration?.pushManager.getSubscription())
      .then((subscription) => {
        if (subscription) setSubscribedEndpoint(subscription.endpoint);
      })
      .catch((err) => setNotice(
        pulseT("This device push subscription could not be checked: {0}", [errorText(err)])));
  }, [websiteId]);

  async function subscribeDevice(ruleId: string): Promise<boolean> {
    if (!pushSupported) {
      setNotice(pulseT("This browser does not support web push."));
      return false;
    }
    if (!pushKey?.publicKey) {
      setNotice(pulseT("Web push is not configured on this server. Set the VAPID keys first."));
      return false;
    }
    setBusy(ruleId);
    setNotice(pulseT("Subscribing this device..."));
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result !== "granted") {
        setNotice(pulseT("Notification permission was not granted, so this device was not subscribed."));
        return false;
      }
      await navigator.serviceWorker.register("/pulse-push-sw.js", { scope: "/" });
      const registration = await navigator.serviceWorker.ready;
      const applicationServerKey = urlBase64ToUint8Array(pushKey.publicKey);
      let subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        const current = subscription.options.applicationServerKey;
        const currentBytes = current ? new Uint8Array(current) : null;
        const sameKey = currentBytes !== null
          && currentBytes.length === applicationServerKey.length
          && currentBytes.every((byte, i) => byte === applicationServerKey[i]);
        if (!sameKey) {
          await subscription.unsubscribe();
          subscription = null;
        }
      }
      if (!subscription) {
        // Some networks never answer the push service; do not leave
        // the button spinning forever. A late success is picked up
        // and saved on the next subscribe click.
        subscription = await Promise.race([
          registration.pushManager.subscribe({
            userVisibleOnly: true, applicationServerKey,
          }),
          new Promise<never>((_, reject) => setTimeout(
            () => reject(new Error(
              "the browser push service did not answer within 30 seconds")),
            30000)),
        ]);
      }
      await gapsFetch<Row>(
        websiteId, `notifications/${ruleId}/push-subscriptions`,
        { method: "POST", body: JSON.stringify({ subscription: subscription.toJSON() }) },
      );
      setSubscribedEndpoint(subscription.endpoint);
      setNotice(pulseT("This device is subscribed to that rule."));
      rules.reload();
      return true;
    } catch (error) {
      setNotice(pulseT("Could not subscribe this device: {0}", [error instanceof Error ? error.message : "unknown error"]));
      return false;
    } finally {
      setBusy("");
    }
  }

  async function unsubscribeDevice(ruleId: string) {
    setBusy(ruleId);
    try {
      const registration = await navigator.serviceWorker.getRegistration("/");
      const subscription = await registration?.pushManager.getSubscription();
      const endpoint = subscription?.endpoint || subscribedEndpoint;
      if (endpoint) {
        await gapsFetch(websiteId, `notifications/${ruleId}/push-subscriptions`, {
          method: "DELETE", body: JSON.stringify({ endpoint }),
        });
      }
      if (subscription) await subscription.unsubscribe();
      setSubscribedEndpoint("");
      setNotice(pulseT("This device is unsubscribed from that rule."));
      rules.reload();
    } catch (error) {
      setNotice(pulseT("Could not unsubscribe this device: {0}", [error instanceof Error ? error.message : "unknown error"]));
    } finally {
      setBusy("");
    }
  }

  const pushStatus = pushSupported === null
    ? "Checking this browser for web push support."
    : !pushSupported
      ? "This browser does not support web push. Try a current Chrome, Edge, Firefox or Safari."
      : pushKey === null
        ? "Checking whether web push is configured on this server."
        : !pushKey.configured
          ? "Web push is not configured on this server yet. Set PULSE_VAPID_PUBLIC_KEY, PULSE_VAPID_PRIVATE_KEY and PULSE_VAPID_SUBJECT, then restart Pulse."
          : subscribedEndpoint
            ? "This device has a push subscription. Use Subscribe this device on a web push rule to attach it to that rule, or Unsubscribe to remove it."
            : permission === "denied"
              ? "Notifications are blocked for this site in the browser. Allow them in the browser site settings, then subscribe."
              : "Create a web push rule, then use Subscribe this device on it. The browser will ask for notification permission.";

  return (
    <>
      <Notice text={notice} />
      <section className="card" style={card} aria-label={pulseT("Notification rules")}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Event and funnel notification rules")} </h2>
        {rules.error ? (
          <LoadError error={rules.error} onRetry={rules.reload} />
        ) : rules.rows.length === 0 ? (
          <Empty title={pulseT("No notification rules yet")}
            hint={pulseT("Rules fire when an event happens or a funnel completes, separate from threshold alerts.")} />
        ) : (
          <div className="table-wrap" style={{ overflowX: "auto" }}>
            <table className="data-table" style={{ width: "100%", minWidth: 0 }}>
              <thead><tr>
                <th> {pulseT("Name")} </th><th> {pulseT("Trigger")} </th><th> {pulseT("Actions")} </th>
              </tr></thead>
              <tbody>
                {rules.rows.map((rule) => {
                  const ruleId = text(rule.id, "");
                  const steps = Array.isArray(rule.funnelSteps)
                    ? rule.funnelSteps.map(String).join(" -> ") : "";
                  return (
                    <tr key={ruleId}>
                      <td>
                        {text(rule.name)}
                        <div className="small muted">
                          {CHANNEL_LABELS[text(rule.channel, "")] || text(rule.channel)}
                          {rule.channel === "webpush"
                            ? pulseT(", {0} push device{1}", [text(rule.pushSubscriptions, "0"), rule.pushSubscriptions === 1 ? "" : "s"]) : ""}
                          {rule.enabled ? "" : pulseT(", disabled")}
                          {pulseT(", last fired ")}
                          {rule.lastFiredAt
                            ? formatDateTime(String(rule.lastFiredAt)) : pulseT("never")}
                        </div>
                      </td>
                      <td>{text(rule.kind)}: {text(rule.eventName, steps || "-")}</td>
                      <td>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          <Button variant="outline" size="sm" disabled={busy === ruleId}
                            onClick={async () => {
                              try {
                                const result = await gapsFetch<Row>(
                                  websiteId, `notifications/${ruleId}/test`,
                                  { method: "POST", body: "{}" });
                                setNotice(pulseT("Test sent: {0}", [text(result.status, "done")]));
                              } catch (err) {
                                setNotice(pulseT("The test did not run, nothing was sent: {0}", [errorText(err)]));
                              }
                              history.reload();
                              rules.reload();
                            }}> {pulseT("Test")} </Button>
                          {rule.channel === "webpush" && (subscribedEndpoint ? (
                            <Button variant="outline" size="sm" disabled={busy === ruleId}
                              onClick={() => unsubscribeDevice(ruleId)}>
                               {pulseT("Unsubscribe this device")}
</Button>
                          ) : (
                            <Button variant="primary" size="sm" disabled={busy === ruleId}
                              onClick={() => subscribeDevice(ruleId)}>
                               {pulseT("Subscribe this device")}
</Button>
                          ))}
                          <Button variant="outline" size="sm" disabled={busy === ruleId}
                            onClick={async () => {
                              try {
                                await gapsFetch(websiteId, `notifications/${ruleId}`,
                                  { method: "DELETE" });
                                setNotice(pulseT("Rule deleted."));
                              } catch (err) {
                                setNotice(pulseT("The rule was not deleted: {0}", [errorText(err)]));
                              }
                              rules.reload();
                            }}> {pulseT("Delete")} </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="card" style={card} aria-label={pulseT("Web push on this device")}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Web push on this device")} </h2>
        <p className="small" style={{ margin: 0 }}>{pushStatus}</p>
      </section>
      <div className="grid-2" style={card}>
        <section className="card" aria-label={pulseT("Create notification rule")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Create a rule")} </h2>
          <div style={{ display: "grid", gap: 12 }}>
            <Field label={pulseT("Rule name")} grow>
              <input className="input" value={form.name} placeholder={pulseT("Signup watch")}
                onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <div style={rowFlex}>
              <Field label={pulseT("Fire on")}>
                <CustomSelect label={pulseT("Rule kind")} value={form.kind}
                  options={[
                    { value: "event", label: pulseT("An event happens") },
                    { value: "funnel", label: pulseT("A funnel completes") },
                  ]}
                  onChange={(v) => setForm({ ...form, kind: v })} />
              </Field>
              <Field label={form.kind === "event" ? "Event name" : "Funnel steps (comma separated)"} grow>
                <input className="input" value={form.trigger}
                  placeholder={form.kind === "event" ? "signup" : "add-to-cart, purchase"}
                  onChange={(e) => setForm({ ...form, trigger: e.target.value })} />
              </Field>
            </div>
            <div style={rowFlex}>
              <Field label={pulseT("Deliver by")}>
                <CustomSelect label={pulseT("Delivery channel")} value={form.channel}
                  options={[
                    { value: "webhook", label: pulseT("Webhook") }, { value: "slack", label: pulseT("Slack") },
                    { value: "discord", label: pulseT("Discord") }, { value: "telegram", label: pulseT("Telegram") },
                    { value: "email", label: pulseT("Email") }, { value: "webpush", label: pulseT("Web push") },
                  ]}
                  onChange={(v) => setForm({ ...form, channel: v })} />
              </Field>
              {form.channel === "webpush" ? (
                <p className="small muted" style={{ margin: 0, flex: 1, minWidth: 180 }}>
                   {pulseT("No target address. After creating the rule, subscribe each device from the rules list above.")}
</p>
              ) : (
                <Field label={form.channel === "email" ? "Email address"
                  : form.channel === "telegram" ? "Chat id" : "Target URL"} grow>
                  <input className="input" value={form.target}
                    placeholder={form.channel === "email" ? "ops@example.com"
                      : form.channel === "telegram" ? "-1001234567890"
                        : "https://example.com/hook"}
                    onChange={(e) => setForm({ ...form, target: e.target.value })} />
                </Field>
              )}
            </div>
            {(form.channel === "telegram" || form.channel === "webhook") && (
              <Field label={form.channel === "telegram"
                ? "Bot token" : "Signing secret (optional)"} grow>
                <input className="input" type="password" autoComplete="off" value={form.secret}
                  onChange={(e) => setForm({ ...form, secret: e.target.value })} />
              </Field>
            )}
            <Field label={pulseT("Message template")}>
              <textarea className="input" rows={2} value={form.template}
                onChange={(e) => setForm({ ...form, template: e.target.value })} />
            </Field>
            <p className="small muted" style={{ margin: 0 }}>
               {pulseT("Variables:")} {pulseT("{{rule}} {{website}} {{event}} {{path}} {{distinctId}} {{count}} {{steps}} {{time}}")} {pulseT(". Preview:")} {form.template
                .replace(/\{\{rule\}\}/g, form.name || "Signup watch")
                .replace(/\{\{website\}\}/g, "this website")
                .replace(/\{\{event\}\}/g, form.kind === "event" ? form.trigger || "signup" : "purchase")
                .replace(/\{\{path\}\}/g, "/pricing")
                .replace(/\{\{distinctId\}\}/g, "visitor-42")
                .replace(/\{\{count\}\}/g, "1")
                .replace(/\{\{steps\}\}/g, form.kind === "funnel"
                  ? form.trigger.replace(/,/g, " ->") || "add-to-cart -> purchase"
                  : "add-to-cart -> purchase")
                .replace(/\{\{time\}\}/g, new Date().toISOString())}
            </p>
            {form.channel === "webhook" && (
              <>
                <Field label={pulseT("Webhook headers (JSON, optional)")}>
                  <input className="input" value={form.headers} placeholder={pulseT("{\"x-team\":\"ops\"}")}
                    onChange={(e) => setForm({ ...form, headers: e.target.value })} />
                </Field>
                <Field label={pulseT("Payload transform (JSON object, optional)")}>
                  <textarea className="input" rows={2} value={form.transform} spellCheck={false}
                    placeholder={pulseT("{\"text\":\"{{event}} happened\"}")}
                    style={{ fontFamily: "ui-monospace, monospace", fontSize: 13 }}
                    onChange={(e) => setForm({ ...form, transform: e.target.value })} />
                </Field>
              </>
            )}
            <div><Button variant="primary" onClick={async () => {
              const trigger = form.trigger.trim();
              if (!trigger) { setNotice(pulseT("Name the event or funnel steps first.")); return; }
              const funnelSteps = trigger.split(/,|->/)
                .map((step) => step.trim()).filter(Boolean);
              if (form.kind === "funnel" && funnelSteps.length < 2) {
                setNotice(pulseT("A funnel rule needs at least two steps, comma separated."));
                return;
              }
              if (form.channel !== "webpush" && !form.target.trim()) {
                setNotice(pulseT("Add where this should be delivered."));
                return;
              }
              if (form.channel === "telegram" && !form.secret.trim()) {
                setNotice(pulseT("Telegram needs the bot token."));
                return;
              }
              let customHeaders: Row = {};
              if (form.headers.trim()) {
                try { customHeaders = JSON.parse(form.headers) as Row; }
                catch { setNotice(pulseT("Headers need to be valid JSON.")); return; }
              }
              let transform: Row | undefined;
              if (form.transform.trim()) {
                try {
                  const parsed = JSON.parse(form.transform) as unknown;
                  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
                    setNotice(pulseT("The payload transform needs to be a JSON object."));
                    return;
                  }
                  transform = parsed as Row;
                } catch { setNotice(pulseT("The payload transform needs to be valid JSON.")); return; }
              }
              let created: Row;
              try {
                created = await gapsFetch<Row>(websiteId, "notifications/rules", {
                method: "POST",
                body: JSON.stringify({
                  name: form.name.trim() || "Notification rule",
                  kind: form.kind,
                  ...(form.kind === "event"
                    ? { eventName: trigger } : { funnelSteps }),
                  channel: form.channel,
                  ...(form.channel === "webpush"
                    ? {} : { channelTarget: form.target.trim() }),
                  ...(form.secret.trim()
                    ? { channelSecret: form.secret.trim() } : {}),
                  template: form.template,
                  ...(form.channel === "webhook"
                    ? { customHeaders, ...(transform ? { transform } : {}) } : {}),
                }),
                });
              } catch (err) {
                setNotice(pulseT("Rule not created: {0}", [errorText(err)]));
                return;
              }
              setForm({ ...form, trigger: "", target: "", secret: "" });
              rules.reload();
              if (form.channel === "webpush" && permission === "granted"
                && pushKey?.publicKey && text(created.id, "")) {
                await subscribeDevice(text(created.id, ""));
              } else if (form.channel === "webpush") {
                setNotice(pulseT("Rule created. Now use Subscribe this device on it in the rules list."));
              } else {
                setNotice(pulseT("Rule created."));
              }
            }}> {pulseT("Create rule")} </Button></div>
          </div>
        </section>
        <section className="card" aria-label={pulseT("Notification history")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Notification history")} </h2>
          <DataTable rows={history.rows} error={history.error} onRetry={history.reload} emptyTitle={pulseT("Nothing sent yet")}
            emptyHint="Every delivery from these rules is logged here."
            columns={[
              { key: "message", label: pulseT("Message"), format: (v, r) => text(v ?? r.event) },
              { key: "status", label: pulseT("Status") },
              { key: "delivered", label: pulseT("Delivered") },
              { key: "createdAt", label: pulseT("When"), format: (v) => v ? formatDateTime(String(v)) : "-" },
            ]} />
        </section>
      </div>
    </>
  );
}

/* ---------------- Channels, AI referrals, network ---------------- */

const CHANNEL_RULES: { channel: string; match: RegExp }[] = [
  { channel: "AI assistants", match: /chatgpt|openai|claude\.ai|perplexity|gemini|bard|copilot|deepseek|you\.com|phind/i },
  { channel: "Paid search", match: /gclid|msclkid|googleads|doubleclick/i },
  { channel: "Paid social", match: /fbclid|ttclid|li_fat_id|twclid/i },
  { channel: "Organic search", match: /google\.|bing\.|duckduckgo|yahoo|ecosia|brave|yandex|baidu/i },
  { channel: "Organic social", match: /twitter|x\.com|facebook|instagram|linkedin|reddit|tiktok|youtube|mastodon|bluesky|threads/i },
  { channel: "Email", match: /mail\.|outlook|gmail|newsletter/i },
  { channel: "Messaging", match: /whatsapp|telegram|discord|slack/i },
  { channel: "Developer", match: /github|gitlab|stackoverflow|dev\.to|hackernews|news\.ycombinator/i },
  { channel: "Referral", match: /.+/ },
];
const CHANNEL_NAMES = [
  "Direct", "Organic search", "Paid search", "Organic social", "Paid social",
  "AI assistants", "Paid AI", "Email", "Messaging", "Developer", "Referral",
  "Display", "Video", "Audio", "Affiliate", "SMS", "Push", "QR code",
  "Print", "Events", "Partners", "Marketplace", "App stores", "Internal",
  "Cross-network", "Shopping", "Maps", "News", "Other",
];

function classifyReferrer(referrer: string): string {
  if (!referrer || referrer === "(direct)" || referrer === "Direct") return "Direct";
  return CHANNEL_RULES.find((rule) => rule.match.test(referrer))?.channel || "Referral";
}

function ChannelsPanel({ websiteId, days }: { websiteId: string; days: string }) {
  const [referrers, setReferrers] = useState<{ x: string; y: number }[]>([]);
  const [refError, setRefError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const server = useGapsList(websiteId, `channels?days=${days}`, [days]);
  useEffect(() => {
    api<{ x: string; y: number }[]>(
      `/api/websites/${websiteId}/metrics?${rangeQuery(days)}&type=referrer&limit=100`)
      .then((rows) => { setReferrers(rows); setRefError(""); })
      .catch((err) => setRefError(`Referrers could not be loaded: ${errorText(err)}`));
  }, [websiteId, days, reloadKey]);

  const totals = new Map<string, number>();
  referrers.forEach((r) => {
    const channel = classifyReferrer(r.x);
    totals.set(channel, (totals.get(channel) || 0) + num(r.y));
  });
  server.rows.forEach((r) => {
    const channel = text(r.channel ?? r.name, "");
    if (channel) totals.set(channel, num(r.visits ?? r.count ?? r.y));
  });
  const channelRows = [...totals.entries()].sort((a, b) => b[1] - a[1])
    .map(([channel, visits]) => ({ id: channel, channel, visits }));
  const aiRows = referrers.filter((r) => classifyReferrer(r.x) === "AI assistants");
  const aiTotal = aiRows.reduce((s, r) => s + num(r.y), 0);
  const grand = channelRows.reduce((s, r) => s + r.visits, 0);

  return (
    <>
      <LoadError error={refError || server.error}
        onRetry={() => { setReloadKey((n) => n + 1); server.reload(); }} />
      <StatCells cells={[
        { label: pulseT("Channels seen"), value: `${channelRows.length} of ${CHANNEL_NAMES.length}` },
        { label: pulseT("AI referral visits"), value: formatNumber(aiTotal) },
        { label: pulseT("AI share"), value: grand ? `${Math.round((aiTotal / grand) * 1000) / 10}%` : "0%" },
        { label: pulseT("Referrers classified"), value: formatNumber(referrers.length) },
      ]} />
      <div className="grid-2" style={card}>
        <section className="card" aria-label={pulseT("Channels")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Channels")} </h2>
          <DataTable rows={channelRows} emptyTitle={pulseT("No channel data in this range")}
            emptyHint="Referrers are grouped into channels, including AI assistants and paid AI. Ad click ids recover the source when the referrer is missing."
            columns={[
              { key: "channel", label: pulseT("Channel") },
              { key: "visits", label: pulseT("Visits"), format: (v) => formatNumber(num(v)) },
              { key: "share", label: pulseT("Share"), format: (_v, r) => grand ? `${Math.round((num(r.visits) / grand) * 1000) / 10}%` : "-" },
            ]} />
        </section>
        <section className="card" aria-label={pulseT("AI referrals")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("AI referrals")} </h2>
          <DataTable rows={aiRows.map((r) => ({ id: r.x, source: r.x, visits: r.y }))}
            emptyTitle={pulseT("No AI referrals in this range")}
            emptyHint="Visits arriving from AI assistants and answer engines are listed here, next to search, so both can be read together."
            columns={[
              { key: "source", label: pulseT("Source") },
              { key: "visits", label: pulseT("Visits"), format: (v) => formatNumber(num(v)) },
            ]} />
        </section>
      </div>
    </>
  );
}

function NetworkPanel({ websiteId, days }: { websiteId: string; days: string }) {
  const network = useGapsList(websiteId, `network?days=${days}`, [days]);
  const [dimension, setDimension] = useState("isp");
  const rows = network.rows.filter((r) => !r.dimension || text(r.dimension, "") === dimension);
  return (
    <section className="card" style={card} aria-label={pulseT("Network breakdowns")}>
      <div style={{ ...rowFlex, justifyContent: "space-between", marginBottom: 12 }}>
        <h2 style={{ fontSize: 16, margin: 0 }}> {pulseT("Network")} </h2>
        <CustomSelect label={pulseT("Network dimension")} value={dimension}
          options={[
            { value: "isp", label: pulseT("ISP") }, { value: "organisation", label: pulseT("Organisation") },
            { value: "usageType", label: pulseT("Usage type") },
            { value: "connectionType", label: pulseT("Connection type") },
          ]}
          onChange={setDimension} />
      </div>
      <DataTable rows={rows} error={network.error} onRetry={network.reload} emptyTitle={pulseT("No network data yet")}
        emptyHint="ISP, organisation, usage and connection breakdowns need a network-aware geolocation database on the server. Once one is configured, rows appear here."
        columns={[
          { key: "name", label: pulseT("Name"), format: (v, r) => text(v ?? r.value ?? r.x) },
          { key: "visits", label: pulseT("Visits"), format: (v, r) => formatNumber(num(v ?? r.count ?? r.y)) },
        ]} />
    </section>
  );
}

/* ---------------- AI observability and CAPTCHA ---------------- */

function AiPanel({ websiteId, days }: { websiteId: string; days: string }) {
  const generations = useGapsList(websiteId, `ai/generations?days=${days}`, [days]);
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({ provider: "openai", model: "", apiKey: "" });
  const total = (key: string) => generations.rows.reduce((s, r) => s + num(r[key]), 0);
  const errors = generations.rows.filter((r) => r.error).length;

  return (
    <>
      <Notice text={notice} />
      <StatCells cells={[
        { label: pulseT("Generations"), value: formatNumber(generations.rows.length) },
        { label: pulseT("Tokens"), value: formatNumber(total("tokens") || total("totalTokens")) },
        { label: pulseT("Cost"), value: `$${(total("cost")).toFixed(2)}` },
        { label: pulseT("Errors"), value: formatNumber(errors) },
      ]} />
      <section className="card" style={card} aria-label={pulseT("AI generations")}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("LLM generations")} </h2>
        <DataTable rows={generations.rows} error={generations.error} onRetry={generations.reload} emptyTitle={pulseT("No generations recorded yet")}
          emptyHint="Send generation events with model, tokens, cost and latency, tied to a visitor or session, and they are listed here."
          columns={[
            { key: "model", label: pulseT("Model") },
            { key: "tokens", label: pulseT("Tokens"), format: (v, r) => formatNumber(num(v ?? r.totalTokens)) },
            { key: "cost", label: pulseT("Cost"), format: (v) => `$${num(v).toFixed(4)}` },
            { key: "latencyMs", label: pulseT("Latency"), format: (v) => v === undefined ? "-" : `${formatNumber(num(v))} ms` },
            { key: "visitorId", label: pulseT("Visitor") },
            { key: "error", label: pulseT("Error") },
          ]} />
      </section>
      <section className="card" style={card} aria-label={pulseT("AI provider settings")}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Provider connection")} </h2>
        <div style={rowFlex}>
          <Field label={pulseT("Provider")}>
            <CustomSelect label={pulseT("AI provider")} value={form.provider}
              options={[
                { value: "openai", label: pulseT("OpenAI") }, { value: "anthropic", label: pulseT("Anthropic") },
                { value: "custom", label: pulseT("Custom endpoint") },
              ]}
              onChange={(v) => setForm({ ...form, provider: v })} />
          </Field>
          <Field label={pulseT("Model")} grow>
            <input className="input" value={form.model} placeholder={pulseT("gpt-4o-mini")}
              onChange={(e) => setForm({ ...form, model: e.target.value })} />
          </Field>
          <Field label={pulseT("API key")} grow>
            <input className="input" type="password" autoComplete="off" value={form.apiKey}
              onChange={(e) => setForm({ ...form, apiKey: e.target.value })} />
          </Field>
          <Button variant="primary" onClick={async () => {
            const ok = await postForm(websiteId, "ai/config", { ...form }, setNotice,
              "Provider settings saved on the server.");
            if (ok) setForm({ ...form, apiKey: "" });
          }}> {pulseT("Save")} </Button>
        </div>
        <p className="small muted" style={{ marginBottom: 0 }}>
           {pulseT("The key stays on your server and is never shown again.")}
</p>
      </section>
    </>
  );
}

function CaptchaPanel({ websiteId, days }: { websiteId: string; days: string }) {
  const stats = useGapsList(websiteId, `captcha/stats?days=${days}`, [days]);
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({ difficulty: "medium", language: "en", appearance: "auto", fieldName: "pulse-captcha-token" });
  const totals = stats.rows[0] || {};
  const embed = `<div data-pulse-captcha="${websiteId}" data-difficulty="${form.difficulty}"></div>\n<script async src="/captcha.js"></script>`;

  return (
    <>
      <Notice text={notice} />
      <LoadError error={stats.error} onRetry={stats.reload} />
      <StatCells cells={[
        { label: pulseT("Challenges"), value: formatNumber(num(totals.generated ?? totals.challenges)) },
        { label: pulseT("Passed"), value: formatNumber(num(totals.passed)) },
        { label: pulseT("Failed"), value: formatNumber(num(totals.failed)) },
        { label: pulseT("Replayed tokens"), value: formatNumber(num(totals.replayed)) },
      ]} />
      <div className="grid-2" style={card}>
        <section className="card" aria-label={pulseT("CAPTCHA settings")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Proof-of-work CAPTCHA")} </h2>
          <p className="small muted">
             {pulseT("An invisible challenge that costs a bot compute instead of asking a person to solve a puzzle.")}
</p>
          <div style={{ display: "grid", gap: 12 }}>
            <div style={rowFlex}>
              <Field label={pulseT("Difficulty")}>
                <CustomSelect label={pulseT("Difficulty")} value={form.difficulty}
                  options={[
                    { value: "low", label: pulseT("Low") }, { value: "medium", label: pulseT("Medium") },
                    { value: "high", label: pulseT("High") },
                  ]}
                  onChange={(v) => setForm({ ...form, difficulty: v })} />
              </Field>
              <Field label={pulseT("Appearance")}>
                <CustomSelect label={pulseT("Appearance")} value={form.appearance}
                  options={[
                    { value: "auto", label: pulseT("Match page") }, { value: "light", label: pulseT("Light") },
                    { value: "dark", label: pulseT("Dark") },
                  ]}
                  onChange={(v) => setForm({ ...form, appearance: v })} />
              </Field>
              <Field label={pulseT("Language")}>
                <input className="input" value={form.language}
                  onChange={(e) => setForm({ ...form, language: e.target.value })} />
              </Field>
            </div>
            <Field label={pulseT("Token field name")}>
              <input className="input" value={form.fieldName}
                onChange={(e) => setForm({ ...form, fieldName: e.target.value })} />
            </Field>
            <div><Button variant="primary" onClick={() =>
              postForm(websiteId, "captcha/config", { ...form }, setNotice, "CAPTCHA settings saved.")
            }> {pulseT("Save settings")} </Button></div>
          </div>
        </section>
        <section className="card" aria-label={pulseT("CAPTCHA embed")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Embed and validation")} </h2>
          <Field label={pulseT("Widget snippet")}>
            <textarea className="input" rows={3} readOnly value={embed}
              style={{ fontFamily: "ui-monospace, monospace", fontSize: 13 }} />
          </Field>
          <div style={{ ...rowFlex, marginTop: 12 }}>
            <Button variant="outline" onClick={async () => {
              setNotice(await copyText(embed) ? pulseT("Snippet copied.") : COPY_FAILED);
            }}> {pulseT("Copy snippet")} </Button>
          </div>
          <p className="small muted" style={{ marginBottom: 0 }}>
             {pulseT("Your server validates the token against the gaps CAPTCHA validation endpoint with the site secret. Challenge outcomes, solve time and failure reasons are counted above.")}
</p>
        </section>
      </div>
    </>
  );
}

/* ---------------- Live widget, wallboard, transfer, keys, usage ---------------- */

function useLiveCount(websiteId: string, enabled = true) {
  const [count, setCount] = useState<number | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!enabled || !websiteId) return;
    let stopped = false;
    const tick = () => {
      api<{ visitors: number }>(`/api/websites/${websiteId}/active`)
        .then((d) => { if (!stopped) { setCount(num(d.visitors)); setError(""); } })
        .catch((err) => {
          if (!stopped) {
            setCount(null);
            setError(pulseT("Live count could not be loaded: {0}", [errorText(err)]));
          }
        });
    };
    tick();
    const timer = setInterval(tick, 15000);
    return () => { stopped = true; clearInterval(timer); };
  }, [websiteId, enabled]);
  return { count, error };
}

/* Browser tab live count, mounted by the shell inside a website. */
export function TabLiveCount({ websiteId }: { websiteId: string }) {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    setEnabled(window.localStorage.getItem("pulse_tab_live_count") === "1");
    const onStorage = () =>
      setEnabled(window.localStorage.getItem("pulse_tab_live_count") === "1");
    window.addEventListener("pulse-tab-live-count", onStorage);
    return () => window.removeEventListener("pulse-tab-live-count", onStorage);
  }, []);
  const { count } = useLiveCount(websiteId, enabled);
  useEffect(() => {
    if (!enabled || count === null) return;
    const original = document.title.replace(/^\(\d+ live\) /, "");
    document.title = `(${count} live) ${original}`;
    return () => { document.title = original; };
  }, [enabled, count]);
  return null;
}

function LivePanel({ websiteId }: { websiteId: string }) {
  const { count, error: liveError } = useLiveCount(websiteId);
  const [wallboard, setWallboard] = useState(false);
  const [notice, setNotice] = useState("");
  const [theme, setTheme] = useState("auto");
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const embed = `<iframe src="${origin}/embed/live/${websiteId}?theme=${theme}" width="320" height="120" style="border:0" title="Live visitors"></iframe>`;

  return (
    <>
      <Notice text={notice} />
      <div className="grid-2" style={card}>
        <section className="card" aria-label={pulseT("Live visitor widget")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Live visitor widget")} </h2>
          <p style={{ fontSize: 40, fontWeight: 700, margin: "8px 0" }}>
            {count === null ? "-" : formatNumber(count)}
            <span className="small muted" style={{ fontWeight: 400 }}>  {pulseT("visitors right now")} </span>
          </p>
          {liveError && <p className="error-text" role="alert">{liveError}</p>}
          <div style={{ ...rowFlex, marginBottom: 12 }}>
            <Field label={pulseT("Widget theme")}>
              <CustomSelect label={pulseT("Widget theme")} value={theme}
                options={[
                  { value: "auto", label: pulseT("Match page") }, { value: "light", label: pulseT("Light") },
                  { value: "dark", label: pulseT("Dark") },
                ]}
                onChange={setTheme} />
            </Field>
            <Button variant="outline" onClick={async () => {
              setNotice(await copyText(embed) ? pulseT("Embed code copied.") : COPY_FAILED);
            }}> {pulseT("Copy embed code")} </Button>
          </div>
          <Field label={pulseT("Embed code")}>
            <textarea className="input" rows={3} readOnly value={embed}
              style={{ fontFamily: "ui-monospace, monospace", fontSize: 13 }} />
          </Field>
        </section>
        <section className="card" aria-label={pulseT("Wallboard")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Wallboard mode")} </h2>
          <p className="small muted">
             {pulseT("A full-screen board for a shared screen: live count first, then today so far. It refreshes on its own and needs no interaction.")}
</p>
          <Button variant="primary" onClick={() => setWallboard(true)}> {pulseT("Open wallboard")} </Button>
          <p className="small muted" style={{ marginBottom: 0 }}>
             {pulseT("The same board opens from any dashboard link with ?wallboard=1 added.")}
</p>
        </section>
      </div>
      {wallboard && (
        <div role="dialog" aria-label={pulseT("Wallboard")} style={{
          position: "fixed", inset: 0, zIndex: 90, background: "var(--surface)",
          color: "var(--text)", display: "flex", flexDirection: "column",
          alignItems: "center", justifyContent: "center", gap: 12, padding: 24, textAlign: "center",
        }}>
          <p className="muted" style={{ margin: 0 }}> {pulseT("Visitors right now")} </p>
          <p style={{ fontSize: "clamp(72px, 18vw, 180px)", fontWeight: 800, margin: 0, lineHeight: 1 }}>
            {count === null ? "-" : formatNumber(count)}
          </p>
          <Button variant="outline" onClick={() => setWallboard(false)}> {pulseT("Close wallboard")} </Button>
        </div>
      )}
    </>
  );
}

function OrgPanel({ websiteId }: { websiteId: string }) {
  const keys = useGapsList(websiteId, "org/api-keys");
  const usage = useGapsList(websiteId, "org/api-usage");
  const segments = useGapsList(websiteId, "org/segments");
  const [notice, setNotice] = useState("");
  const [transfer, setTransfer] = useState({ email: "", organisation: "" });
  const [keyForm, setKeyForm] = useState({ name: "", scope: "read" });
  const [newKey, setNewKey] = useState("");
  const [segment, setSegment] = useState({ name: "", scope: "organisation", filters: "" });

  const now = new Date();
  const dayOfMonth = now.getDate();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const monthTotal = usage.rows.reduce((s, r) => s + num(r.requests ?? r.count), 0);
  const projection = dayOfMonth > 0 ? Math.round((monthTotal / dayOfMonth) * daysInMonth) : monthTotal;

  return (
    <>
      <Notice text={notice} />
      <StatCells cells={[
        { label: pulseT("API requests this month"), value: formatNumber(monthTotal) },
        { label: pulseT("Projected month end"), value: formatNumber(projection) },
        { label: pulseT("Organisation keys"), value: formatNumber(keys.rows.length) },
        { label: pulseT("Saved segments"), value: formatNumber(segments.rows.length) },
      ]} />
      <div className="grid-2" style={card}>
        <section className="card" aria-label={pulseT("Organisation API keys")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Organisation API keys")} </h2>
          <DataTable rows={keys.rows} error={keys.error} onRetry={keys.reload} emptyTitle={pulseT("No organisation keys yet")}
            emptyHint="Organisation keys carry scoped resource permissions, unlike personal keys which follow one user."
            columns={[
              { key: "name", label: pulseT("Name") }, { key: "scope", label: pulseT("Scope") },
              { key: "prefix", label: pulseT("Key"), format: (v) => v ? `${text(v)}...` : "-" },
              { key: "lastUsedAt", label: pulseT("Last used"), format: (v) => v ? new Date(String(v)).toLocaleDateString(getStoredLocale()) : "Never" },
            ]} />
          <div style={{ ...rowFlex, marginTop: 12 }}>
            <Field label={pulseT("Key name")} grow>
              <input className="input" value={keyForm.name}
                onChange={(e) => setKeyForm({ ...keyForm, name: e.target.value })} />
            </Field>
            <Field label={pulseT("Scope")}>
              <CustomSelect label={pulseT("Key scope")} value={keyForm.scope}
                options={[
                  { value: "read", label: pulseT("Read only") }, { value: "write", label: pulseT("Read and write") },
                  { value: "ingest", label: pulseT("Ingestion only") },
                ]}
                onChange={(v) => setKeyForm({ ...keyForm, scope: v })} />
            </Field>
            <Button variant="primary" onClick={async () => {
              if (!keyForm.name.trim()) { setNotice(pulseT("Name the key first.")); return; }
              try {
                const data = await gapsFetch<Row>(websiteId, "org/api-keys", {
                  method: "POST", body: JSON.stringify(keyForm),
                });
                setNewKey(text(data.key ?? data.secret, ""));
                setNotice(pulseT("Key created. Copy it now, it is not shown again."));
                keys.reload();
              } catch (err) {
                setNotice(pulseT("The key was not created: {0}", [errorText(err)]));
              }
            }}> {pulseT("Create key")} </Button>
          </div>
          {newKey && (
            <Field label={pulseT("New key (shown once)")}>
              <input className="input" readOnly value={newKey} onFocus={(e) => e.target.select()} />
            </Field>
          )}
        </section>
        <section className="card" aria-label={pulseT("API usage")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("API usage")} </h2>
          <DataTable rows={usage.rows} error={usage.error} onRetry={usage.reload} emptyTitle={pulseT("No API usage recorded yet")}
            emptyHint="Requests per key and endpoint appear here, with a month-end projection from the daily average."
            columns={[
              { key: "endpoint", label: pulseT("Endpoint"), format: (v, r) => text(v ?? r.key ?? r.name) },
              { key: "requests", label: pulseT("Requests"), format: (v, r) => formatNumber(num(v ?? r.count)) },
              { key: "errors", label: pulseT("Errors"), format: (v) => formatNumber(num(v)) },
            ]} />
          <p className="small muted" style={{ marginBottom: 0 }}>
             {pulseT("Projection:")} {formatNumber(monthTotal)}  {pulseT("requests in")} {dayOfMonth}  {pulseT("days points to about")} {" "}
            {formatNumber(projection)}  {pulseT("by month end.")}
</p>
        </section>
      </div>
      <div className="grid-2" style={card}>
        <section className="card" aria-label={pulseT("Transfer website")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Transfer this website")} </h2>
          <p className="small muted">
             {pulseT("Moving a site keeps its data. The receiving organisation accepts through a link that expires in seven days.")}
</p>
          <div style={{ display: "grid", gap: 12 }}>
            <Field label={pulseT("Receiving organisation")}>
              <input className="input" value={transfer.organisation}
                onChange={(e) => setTransfer({ ...transfer, organisation: e.target.value })} />
            </Field>
            <Field label={pulseT("Their admin email")}>
              <input className="input" value={transfer.email} placeholder={pulseT("admin@example.com")}
                onChange={(e) => setTransfer({ ...transfer, email: e.target.value })} />
            </Field>
            <div><Button variant="outline" onClick={async () => {
              if (!transfer.email.includes("@")) { setNotice(pulseT("A valid admin email is needed.")); return; }
              await postForm(websiteId, "transfer", { ...transfer }, setNotice,
                "Transfer link created. It expires in seven days.");
            }}> {pulseT("Create transfer link")} </Button></div>
          </div>
        </section>
        <section className="card" aria-label={pulseT("Organisation saved segments")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Saved segments")} </h2>
          <DataTable rows={segments.rows} error={segments.error} onRetry={segments.reload} emptyTitle={pulseT("No saved segments yet")}
            emptyHint="Segments can be scoped to this website or shared across the organisation."
            columns={[
              { key: "name", label: pulseT("Name") }, { key: "scope", label: pulseT("Scope") },
              { key: "filters", label: pulseT("Filters"), format: (v) => typeof v === "object" && v ? JSON.stringify(v) : text(v) },
            ]} />
          <div style={{ display: "grid", gap: 12, marginTop: 12 }}>
            <div style={rowFlex}>
              <Field label={pulseT("Segment name")} grow>
                <input className="input" value={segment.name}
                  onChange={(e) => setSegment({ ...segment, name: e.target.value })} />
              </Field>
              <Field label={pulseT("Scope")}>
                <CustomSelect label={pulseT("Segment scope")} value={segment.scope}
                  options={[
                    { value: "organisation", label: pulseT("Organisation") },
                    { value: "website", label: pulseT("This website") },
                  ]}
                  onChange={(v) => setSegment({ ...segment, scope: v })} />
              </Field>
            </div>
            <Field label={pulseT("Filters (key=value, comma separated)")}>
              <input className="input" value={segment.filters} placeholder={pulseT("country=DE, device=mobile")}
                onChange={(e) => setSegment({ ...segment, filters: e.target.value })} />
            </Field>
            <div><Button variant="primary" onClick={async () => {
              if (!segment.name.trim()) { setNotice(pulseT("Name the segment first.")); return; }
              const filters: Row = {};
              segment.filters.split(",").forEach((pair) => {
                const [k, ...rest] = pair.split("=");
                if (k?.trim()) filters[k.trim()] = rest.join("=").trim();
              });
              const ok = await postForm(websiteId, "org/segments",
                { name: segment.name.trim(), scope: segment.scope, filters },
                setNotice, "Segment saved.");
              if (ok) { setSegment({ name: "", scope: "organisation", filters: "" }); segments.reload(); }
            }}> {pulseT("Save segment")} </Button></div>
          </div>
        </section>
      </div>
    </>
  );
}

/* ---------------- Replay, errors, performance, preferences ---------------- */

function QualityPanel({ websiteId, days }: { websiteId: string; days: string }) {
  const rage = useGapsList(websiteId, `replay/rage-clicks?days=${days}`, [days]);
  const phases = useGapsList(websiteId, `performance/phases?days=${days}`, [days]);
  const [notice, setNotice] = useState("");
  const [replay, setReplay] = useState<Row>({});
  const [issues, setIssues] = useState<Row[]>([]);

  useEffect(() => {
    gapsFetch<Row>(websiteId, "replay/config").then(setReplay)
      .catch((err) => setNotice(pulseT("Replay settings could not be loaded: {0}", [errorText(err)])));
    api<{ data: Row[] }>(`/api/websites/${websiteId}/errors?${rangeQuery(days)}&page=1&pageSize=15`)
      .then((d) => setIssues(d.data || []))
      .catch((err) => setNotice(pulseT("Error impact could not be loaded: {0}", [errorText(err)])));
  }, [websiteId, days]);

  const saveReplay = async (next: Row) => {
    const prev = replay;
    setReplay(next);
    if (!await postForm(websiteId, "replay/config", next, setNotice, "Replay settings saved.")) {
      setReplay(prev);
    }
  };
  const phaseNames = ["dns", "tls", "connection", "response", "render", "domLoad", "ttfb", "fullLoad"];
  const phaseRow = phases.rows[0] || {};
  const phaseMax = Math.max(1, ...phaseNames.map((p) => num(phaseRow[p])));

  return (
    <>
      <Notice text={notice} />
      <div className="grid-2" style={card}>
        <section className="card" aria-label={pulseT("Rage clicks")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Rage clicks in replays")} </h2>
          <DataTable rows={rage.rows} error={rage.error} onRetry={rage.reload} emptyTitle={pulseT("No rage clicks in this range")}
            emptyHint="Repeated fast clicks on one element are marked on the replay timeline and listed here by page and element."
            columns={[
              { key: "path", label: pulseT("Page"), format: (v, r) => text(v ?? r.page) },
              { key: "element", label: pulseT("Element"), format: (v, r) => text(v ?? r.selector) },
              { key: "count", label: pulseT("Bursts"), format: (v) => formatNumber(num(v)) },
              { key: "sessions", label: pulseT("Sessions"), format: (v) => formatNumber(num(v)) },
            ]} />
        </section>
        <section className="card" aria-label={pulseT("Replay privacy controls")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Replay masking controls")} </h2>
          <div style={{ display: "grid", gap: 12 }}>
            <div style={rowFlex}>
              <Toggle label={pulseT("Mask all text")} checked={Boolean(replay.maskAllText)}
                onChange={(v) => saveReplay({ ...replay, maskAllText: v })} />
              <Toggle label={pulseT("Mask all inputs")} checked={replay.maskInputs !== false}
                onChange={(v) => saveReplay({ ...replay, maskInputs: v })} />
              <Toggle label={pulseT("Block iframes")} checked={replay.blockIframes !== false}
                onChange={(v) => saveReplay({ ...replay, blockIframes: v })} />
            </div>
            <Field label={pulseT("Mask selectors (one per line)")}>
              <textarea className="input" rows={2} value={text(replay.maskSelectors, "")}
                placeholder={".account-number\n#email"}
                onChange={(e) => setReplay({ ...replay, maskSelectors: e.target.value })} />
            </Field>
            <Field label={pulseT("Block selectors (one per line)")}>
              <textarea className="input" rows={2} value={text(replay.blockSelectors, "")}
                placeholder={".chat-widget"}
                onChange={(e) => setReplay({ ...replay, blockSelectors: e.target.value })} />
            </Field>
            <div><Button variant="primary" onClick={() => saveReplay(replay)}>
               {pulseT("Save replay settings")} </Button></div>
          </div>
        </section>
      </div>
      <section className="card" style={card} aria-label={pulseT("Error impact")}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Errors: affected visitors and regressions")} </h2>
        <DataTable rows={issues} emptyTitle={pulseT("No errors in this range")}
          emptyHint="Grouped errors show how many visitors they affected. One that returns after being resolved is marked regressed."
          columns={[
            { key: "title", label: pulseT("Error") },
            { key: "status", label: pulseT("State"), format: (v, r) =>
              r.regressed ? "Regressed" : text(v) },
            { key: "occurrences", label: pulseT("Occurrences"), format: (v) => formatNumber(num(v)) },
            { key: "visitors", label: pulseT("Visitors affected"), format: (v, r) =>
              formatNumber(num(v ?? r.affectedVisitors ?? r.affectedUsers)) },
            { key: "lastSeenAt", label: pulseT("Last seen"), format: (v) =>
              v ? formatDateTime(String(v)) : "-" },
          ]} />
      </section>
      <section className="card" style={card} aria-label={pulseT("Performance timing phases")}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Load timing phases")} </h2>
        {phases.error ? (
          <LoadError error={phases.error} onRetry={phases.reload} />
        ) : phases.rows.length === 0 ? (
          <Empty title={pulseT("No phase timings yet")}
            hint={pulseT("DNS, TLS, connection, response and render timings appear here once the tracker reports navigation timing.")} />
        ) : (
          <div style={{ display: "grid", gap: 8 }}>
            {phaseNames.map((phase) => (
              <div key={phase} style={{ display: "flex", gap: 12, alignItems: "center" }}>
                <span className="small" style={{ width: 110, textTransform: "capitalize" }}>
                  {phase === "ttfb" ? pulseT("TTFB") : phase.replace(/([A-Z])/g, " $1")}
                </span>
                <div style={{ flex: 1, height: 12, background: "var(--sunken)", borderRadius: 6, overflow: "hidden" }}>
                  <div style={{
                    width: `${(num(phaseRow[phase]) / phaseMax) * 100}%`, height: "100%",
                    background: "var(--primary)", borderRadius: 6,
                  }} />
                </div>
                <span className="small muted" style={{ width: 90, textAlign: "right" }}>
                  {formatNumber(Math.round(num(phaseRow[phase])))} ms
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}

const TIMEZONES = [
  "UTC", "Europe/London", "Europe/Berlin", "Europe/Paris", "Asia/Kolkata",
  "Asia/Dubai", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney",
  "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles",
  "America/Sao_Paulo", "Africa/Cairo",
];

function PreferencesPanel({ websiteId }: { websiteId: string }) {
  const t = useT();
  const [notice, setNotice] = useState("");
  const [timezone, setTimezone] = useState("UTC");
  const [hourFormat, setHourFormat] = useState<TimeFormat>("language");
  const [tabCount, setTabCount] = useState(false);

  useEffect(() => {
    setTimezone(window.localStorage.getItem("pulse_timezone")
      || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
    setHourFormat(getTimeFormat());
    setTabCount(window.localStorage.getItem("pulse_tab_live_count") === "1");
    gapsFetch<Row>(websiteId, "settings").then((d) => {
      if (d?.timezone) setTimezone(String(d.timezone));
    }).catch((err) => setNotice(
      pulseT("Saved time preferences could not be loaded: {0}", [errorText(err)])));
  }, [websiteId]);

  const save = async () => {
    /* Server first: local choices only change once the save is accepted,
       so the two cannot silently disagree. */
    const ok = await postForm(websiteId, "settings",
      { timezone, hourFormat, tabLiveCount: tabCount },
      setNotice, "Preferences saved. Dates and clock times across Pulse use these settings.");
    if (!ok) return;
    window.localStorage.setItem("pulse_timezone", timezone);
    storeTimeFormat(hourFormat);
    window.localStorage.setItem("pulse_tab_live_count", tabCount ? "1" : "0");
    window.dispatchEvent(new Event("pulse-tab-live-count"));
  };

  const sample = new Date().toLocaleString(getStoredLocale(), {
    timeZone: TIMEZONES.includes(timezone) ? timezone : "UTC",
    ...(hourFormat === "language" ? {} : { hour12: hourFormat === "12h" }),
  });

  return (
    <>
      <Notice text={notice} />
      <section className="card" style={card} aria-label={pulseT("Time preferences")}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>{t("Timezone")}  {pulseT("and")} {t("Time format").toLowerCase()}</h2>
        <div style={{ ...rowFlex, marginBottom: 12 }}>
          <Field label={t("Timezone")}>
            <CustomSelect label={t("Timezone")} value={timezone}
              options={[...new Set([timezone, ...TIMEZONES])].map((tz) => ({ value: tz, label: tz }))}
              onChange={setTimezone} />
          </Field>
          <Field label={t("Time format")}>
            <CustomSelect label={t("Time format")} value={hourFormat}
              options={[
                { value: "language", label: t("Follow language") },
                { value: "24h", label: `${t("24 hour")} (14:30)` },
                { value: "12h", label: pulseT("{0} (2:30 PM)", [t("12 hour")]) },
              ]}
              onChange={(v) => setHourFormat(v as TimeFormat)} />
          </Field>
          <Toggle label={pulseT("Live count in browser tab")} checked={tabCount} onChange={setTabCount} />
          <Button variant="primary" onClick={save}> {pulseT("Save preferences")} </Button>
        </div>
        <p className="small muted" style={{ margin: 0 }}>
           {pulseT("Right now in that setting:")} {sample} {pulseT(". This is the same time format choice as in Settings, Preferences, and it changes clock times across Pulse. With the tab count on, the browser tab title shows how many visitors are on the site while you work elsewhere.")}
</p>
      </section>
    </>
  );
}

/* ---------------- Command palette (mounted by the shell) ---------------- */

const PALETTE_TARGETS: { label: string; path: string }[] = [
  { label: "Overview", path: "" }, { label: "Events", path: "/events" },
  { label: "Sessions", path: "/sessions" }, { label: "Realtime", path: "/realtime" },
  { label: "Goals", path: "/goals" }, { label: "Funnels", path: "/funnels" },
  { label: "Journeys", path: "/journeys" }, { label: "Retention", path: "/retention" },
  { label: "Heatmaps", path: "/heatmaps" }, { label: "Replays", path: "/replays" },
  { label: "Segments", path: "/segments" }, { label: "Experiments", path: "/experiments" },
  { label: "Revenue", path: "/revenue" }, { label: "Uptime", path: "/uptime" },
  { label: "Performance", path: "/performance" }, { label: "Errors", path: "/errors" },
  { label: "Alerts", path: "/alerts" }, { label: "Ask Pulse", path: "/ask" },
  { label: "More tools", path: "/gaps" }, { label: "Site settings", path: "/settings" },
];

export function CommandPalette({ websiteId }: { websiteId: string | null }) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((v) => !v);
        setQuery("");
        setHighlight(0);
      }
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const boxRef = useFocusTrap<HTMLDivElement>(open, () => setOpen(false));
  useEffect(() => { if (open) inputRef.current?.focus(); }, [open]);

  const targets = [
    ...(websiteId ? PALETTE_TARGETS.map((t) => ({
      label: t.label, href: `/websites/${websiteId}${t.path}`,
    })) : []),
    { label: pulseT("Websites"), href: "/websites" },
    { label: pulseT("Dashboard"), href: "/dashboard" },
    { label: pulseT("Boards"), href: "/boards" },
    { label: pulseT("Teams"), href: "/teams" },
    { label: pulseT("Settings"), href: "/settings/preferences" },
  ].filter((t) => t.label.toLowerCase().includes(query.trim().toLowerCase()));

  if (!open) return null;
  const go = (href: string) => { setOpen(false); router.push(href); };
  return (
    <div role="dialog" aria-modal="true" aria-label={pulseT("Command palette")} onClick={() => setOpen(false)} style={{
      position: "fixed", inset: 0, zIndex: 100, background: "rgba(0,0,0,.35)",
      display: "flex", justifyContent: "center", alignItems: "flex-start", padding: "10vh 16px 16px",
    }}>
      <div ref={boxRef} tabIndex={-1} onClick={(e) => e.stopPropagation()} style={{
        width: "min(560px, 100%)", background: "var(--surface)", color: "var(--text)",
        border: "1px solid var(--border)", borderRadius: 14, overflow: "hidden",
        boxShadow: "0 18px 50px rgba(0,0,0,.25)",
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 14px", borderBottom: "1px solid var(--border)" }}>
          <Search size={16} style={{ color: "var(--muted)" }} />
          <input ref={inputRef} value={query} placeholder={t("Jump to a screen")}
            aria-label={t("Jump to a screen")} role="combobox" aria-expanded="true"
            aria-controls="command-palette-list"
            aria-activedescendant={targets[highlight] ? `command-palette-${highlight}` : undefined}
            style={{ flex: 1, border: 0, background: "transparent", color: "inherit", fontSize: 16, minHeight: 44 }}
            onChange={(e) => { setQuery(e.target.value); setHighlight(0); }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setHighlight((h) => Math.min(targets.length - 1, h + 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setHighlight((h) => Math.max(0, h - 1)); }
              if (e.key === "Enter" && targets[highlight]) go(targets[highlight].href);
            }} />
          <span className="small muted"> {pulseT("Esc")} </span>
        </div>
        <div id="command-palette-list" role="listbox" aria-label={t("Jump to a screen")} style={{ maxHeight: 320, overflowY: "auto", padding: 6 }}>
          {targets.length === 0 ? (
            <p className="small muted" style={{ padding: "10px 12px", margin: 0 }}>{t("No screen matches that.")}</p>
          ) : targets.map((target, i) => (
            <button key={target.href} id={`command-palette-${i}`} type="button" role="option"
              aria-selected={i === highlight} tabIndex={-1}
              onClick={() => go(target.href)}
              onMouseEnter={() => setHighlight(i)}
              style={{
                display: "block", width: "100%", textAlign: "left", border: 0, cursor: "pointer",
                padding: "10px 12px", minHeight: 44, borderRadius: 8, color: "inherit", fontSize: 14,
                background: i === highlight ? "var(--sunken)" : "transparent",
              }}>
              {t(target.label)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------------- Screen shell ---------------- */

const TABS = [
  { value: "bots", label: "Bots and tracker", Icon: Bot },
  { value: "flags", label: "Feature flags", Icon: Flag },
  { value: "groups", label: "Groups", Icon: UsersRound },
  { value: "reports", label: "Report builder", Icon: Table2 },
  { value: "imports", label: "Importers", Icon: Import },
  { value: "notifications", label: "Notifications", Icon: Radio },
  { value: "channels", label: "Channels and AI", Icon: Sparkles },
  { value: "network", label: "Network", Icon: Network },
  { value: "ai", label: "AI observability", Icon: Braces },
  { value: "captcha", label: "CAPTCHA", Icon: ShieldCheck },
  { value: "live", label: "Live and wallboard", Icon: LayoutGrid },
  { value: "org", label: "Organisation", Icon: KeyRound },
  { value: "quality", label: "Replay, errors, speed", Icon: Gauge },
  { value: "preferences", label: "Preferences", Icon: SlidersHorizontal },
];

export function GapViews({ websiteId }: { websiteId: string }) {
  const [tab, setTab] = useState("bots");
  const [days, setDays] = useState("30");
  return (
    <>
      <PageHead title={pulseT("More tools")}
        description={pulseT("Bots, flags, groups, report building, imports, notifications and the rest of the site toolkit in one place.")}
        actions={<PeriodPicker value={days} onChange={setDays} />} />
      <div role="tablist" aria-label={pulseT("More tools sections")}
        style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }} onKeyDown={tabListKeyDown}>
        {TABS.map(({ value, label, Icon }) => (
          <button key={value} role="tab" aria-selected={tab === value} type="button"
            className={`btn ${tab === value ? "primary" : "outline"} sm`}
            onClick={() => setTab(value)}>
            <Icon size={15} /> {label}
          </button>
        ))}
      </div>
      {tab === "bots" && <BotsPanel websiteId={websiteId} days={days} />}
      {tab === "flags" && <FlagsPanel websiteId={websiteId} />}
      {tab === "groups" && <GroupsPanel websiteId={websiteId} />}
      {tab === "reports" && <ReportBuilderPanel websiteId={websiteId} days={days} />}
      {tab === "imports" && <ImportersPanel websiteId={websiteId} />}
      {tab === "notifications" && <NotificationsPanel websiteId={websiteId} />}
      {tab === "channels" && <ChannelsPanel websiteId={websiteId} days={days} />}
      {tab === "network" && <NetworkPanel websiteId={websiteId} days={days} />}
      {tab === "ai" && <AiPanel websiteId={websiteId} days={days} />}
      {tab === "captcha" && <CaptchaPanel websiteId={websiteId} days={days} />}
      {tab === "live" && <LivePanel websiteId={websiteId} />}
      {tab === "org" && <OrgPanel websiteId={websiteId} />}
      {tab === "quality" && <QualityPanel websiteId={websiteId} days={days} />}
      {tab === "preferences" && <PreferencesPanel websiteId={websiteId} />}
      <p className="small muted"> {pulseT("Press Ctrl+K or Cmd+K anywhere for the command palette.")} </p>
    </>
  );
}
