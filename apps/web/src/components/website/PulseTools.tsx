"use client";
import { translate as pulseT, translateOptions as pulseOptions } from "../../i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bell, FlaskConical, Lightbulb, Mail, MessageCircleQuestion, Pause, Play,
  Plus, Radio, Send, Trash2,
} from "lucide-react";
import { Button, CustomSelect, Dialog, MetricList } from "@pulse/ui";
import { api, formatNumber } from "@/lib/api";
import { StatCells } from "@/components/AnalyticsControls";
import { LoadError } from "@/components/Reports";
import { Toggle } from "@/components/Shares";
import {
  ChannelFields, ChannelState, channelLabel, fmtDate, Notice, PageHead, PeriodPicker,
} from "@/components/pulse-shared";

// Insights, Ask Pulse, Alerts, Scheduled Reports, Live Debugger and
// Experiments for one website.

type Totals = {
  pageviews: number; visitors: number; visits: number; bounces: number; bounceRate: number;
};

export function InsightsView({ websiteId }: { websiteId: string }) {
  const [days, setDays] = useState("30");
  const [data, setData] = useState<{
    current: Totals; previous: Totals;
    cards: { kind: string; title: string; detail: string; tone: string }[];
  } | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setData(await api(`/api/pulse/websites/${websiteId}/insights?days=${days}`));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load insights"));
    }
  }, [websiteId, days]);
  useEffect(() => { load(); }, [load]);
  const toneColor = (tone: string) => tone === "good" ? "var(--success-text)" : tone === "warn" ? "var(--warn-text)" : "var(--muted)";
  return (
    <>
      <PageHead title={pulseT("Insights")}
        description={pulseT("Plain readings from the last period against the one before it. Every card comes from the same numbers as the overview.")}
        actions={<PeriodPicker value={days} onChange={setDays} />} />
      <LoadError error={error} onRetry={load} />
      {!data && !error && <div className="card empty"> {pulseT("Reading the numbers")} </div>}
      {data && (
        <>
          <StatCells cells={[
            { label: pulseT("Visitors"), value: formatNumber(data.current.visitors), hint: pulseT("was {0}", [formatNumber(data.previous.visitors)]) },
            { label: pulseT("Pageviews"), value: formatNumber(data.current.pageviews), hint: pulseT("was {0}", [formatNumber(data.previous.pageviews)]) },
            { label: pulseT("Visits"), value: formatNumber(data.current.visits), hint: pulseT("was {0}", [formatNumber(data.previous.visits)]) },
            { label: pulseT("Bounce rate"), value: `${data.current.bounceRate}%`, hint: pulseT("was {0}%", [data.previous.bounceRate]) },
          ]} />
          <div className="grid-2">
            {data.cards.map((card) => (
              <section className="card" key={card.kind} aria-label={card.title}>
                <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                  <Lightbulb size={18} style={{ color: toneColor(card.tone), flex: "none", marginTop: 2 }} />
                  <div>
                    <h2 style={{ fontSize: 16, margin: "0 0 6px" }}>{pulseT(card.title)}</h2>
                    <p className="muted" style={{ margin: 0 }}>{card.detail}</p>
                  </div>
                </div>
              </section>
            ))}
          </div>
        </>
      )}
    </>
  );
}

type AskAnswer = {
  supported: boolean; question: string; answer?: string; message?: string;
  plan?: Record<string, unknown>;
  rows?: { label: string; value: number }[];
  capabilities?: string[]; examples?: string[];
};

export function AskView({ websiteId }: { websiteId: string }) {
  const [question, setQuestion] = useState("");
  const [examples, setExamples] = useState<string[]>([]);
  const [capabilities, setCapabilities] = useState<string[]>([]);
  const [result, setResult] = useState<AskAnswer | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ examples: string[]; capabilities: string[] }>(`/api/pulse/websites/${websiteId}/ask`)
      .then((data) => { setExamples(data.examples); setCapabilities(data.capabilities); })
      .catch((err) => setError(
        pulseT("Example questions could not be loaded: {0}. You can still type a question.", [err instanceof Error ? err.message : "the server did not answer"])));
  }, [websiteId]);
  const ask = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setBusy(true); setError("");
    try {
      setResult(await api(`/api/pulse/websites/${websiteId}/ask`, {
        method: "POST", body: JSON.stringify({ question: trimmed }),
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not answer that"));
    } finally { setBusy(false); }
  };
  return (
    <>
      <PageHead title={pulseT("Ask Pulse")}
        description={pulseT("Ask about this website in plain words. The plan that ran is shown with the answer, and questions outside the supported shapes are refused rather than guessed.")} />
      <LoadError error={error} onRetry={() => ask(question)} />
      <section className="card" aria-label={pulseT("Ask a question")} style={{ marginBottom: 16 }}>
        <div className="field" style={{ marginBottom: 12 }}>
          <label htmlFor="ask-question"> {pulseT("Your question")} </label>
          <input id="ask-question" className="input" value={question}
            placeholder={pulseT("Top pages last 7 days")}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") ask(question); }} />
        </div>
        <Button variant="primary" disabled={busy || !question.trim()} onClick={() => ask(question)}>
          <MessageCircleQuestion size={15} />  {pulseT("Ask")}
</Button>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 16 }}>
          {examples.map((example) => (
            <button key={example} type="button" className="chip"
              style={{ height: "auto", minHeight: 30, textAlign: "left", paddingTop: 5, paddingBottom: 5, border: "none", cursor: "pointer" }}
              onClick={() => { setQuestion(example); ask(example); }}>
              {example}
            </button>
          ))}
        </div>
      </section>
      {result && (
        <section className="card" aria-label={pulseT("Answer")}>
          {result.supported ? (
            <>
              <h2 style={{ fontSize: 16, marginTop: 0 }}>{result.answer}</h2>
              {result.rows && result.rows.length > 0 && (
                <MetricList rows={result.rows} />
              )}
              <p className="muted small" style={{ marginBottom: 0 }}>
                 {pulseT("Plan that ran:")} {Object.entries(result.plan || {})
                  .map(([key, value]) => `${key} ${typeof value === "object" ? JSON.stringify(value) : value}`)
                  .join(", ")}.
              </p>
            </>
          ) : (
            <>
              <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Not a supported question yet")} </h2>
              <p className="muted">{result.message}</p>
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {(result.capabilities || capabilities).map((line) => <li key={line}>{line}</li>)}
              </ul>
            </>
          )}
        </section>
      )}
      {!result && capabilities.length > 0 && (
        <section className="card" aria-label={pulseT("What can be asked")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("What can be asked")} </h2>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {capabilities.map((line) => <li key={line}>{line}</li>)}
          </ul>
        </section>
      )}
    </>
  );
}

type AlertRule = {
  id: string; name: string; metric: string; condition: string; threshold: number;
  windowHours: number; channel: string; channelTarget: string; enabled: boolean;
  cooldownMinutes: number; cooldownUntil: string | null;
  lastFiredAt: string | null;
};

const COOLDOWN_OPTIONS = [
  { value: "0", label: "No cooldown, send every check" },
  { value: "60", label: "Quiet for 1 hour after firing" },
  { value: "360", label: "Quiet for 6 hours after firing" },
  { value: "720", label: "Quiet for 12 hours after firing" },
  { value: "1440", label: "Quiet for 24 hours after firing" },
  { value: "4320", label: "Quiet for 3 days after firing" },
  { value: "10080", label: "Quiet for 7 days after firing" },
];

function cooldownText(minutes: number) {
  if (!minutes) return "No cooldown";
  if (minutes < 60) return `${minutes} minute cooldown`;
  if (minutes % 1440 === 0) return `${minutes / 1440} day cooldown`;
  return `${minutes / 60} hour cooldown`;
}
type AlertLog = {
  id: string; ruleId: string; fired: boolean; message: string;
  delivered: boolean; channel: string; deliveryStatus: string; createdAt: string;
};

const CONDITION_OPTIONS = [
  { value: "spike", label: "Spikes by at least" },
  { value: "drop", label: "Drops by at least" },
  { value: "above", label: "Goes above" },
  { value: "below", label: "Falls below" },
  { value: "nodata", label: "Stops completely" },
];

function conditionText(rule: AlertRule) {
  const metric = rule.metric === "visitors" ? "Visitors" : "Pageviews";
  if (rule.condition === "nodata") return `${metric} stop for ${rule.windowHours} hours`;
  if (rule.condition === "spike") return `${metric} spike ${rule.threshold}% over ${rule.windowHours} hours`;
  if (rule.condition === "drop") return `${metric} drop ${rule.threshold}% over ${rule.windowHours} hours`;
  if (rule.condition === "above") return `${metric} above ${rule.threshold} in ${rule.windowHours} hours`;
  return `${metric} below ${rule.threshold} in ${rule.windowHours} hours`;
}

export function AlertsView({ websiteId }: { websiteId: string }) {
  const [rules, setRules] = useState<AlertRule[]>([]);
  const [logs, setLogs] = useState<AlertLog[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<AlertRule | null>(null);
  const [form, setForm] = useState({
    name: "", metric: "pageviews", condition: "spike", threshold: "50", windowHours: "24",
    cooldownMinutes: "1440",
  });
  const [channel, setChannel] = useState<ChannelState>({
    channel: "webhook", channelTarget: "", channelSecret: "",
  });

  const load = useCallback(async () => {
    try {
      const data = await api<{ rules: AlertRule[]; logs: AlertLog[] }>(
        `/api/pulse/websites/${websiteId}/alerts`);
      setRules(data.rules); setLogs(data.logs); setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load alerts"));
    }
  }, [websiteId]);
  useEffect(() => { load(); }, [load]);

  const create = async () => {
    const threshold = Number(form.threshold);
    const windowHours = Number(form.windowHours);
    if (form.condition !== "nodata" && (!Number.isFinite(threshold) || threshold < 0)) {
      setError(pulseT("Threshold needs to be a number, 0 or more. Nothing was saved."));
      return;
    }
    if (!Number.isFinite(windowHours) || windowHours <= 0) {
      setError(pulseT("Window needs to be a number of hours above 0. Nothing was saved."));
      return;
    }
    try {
      await api(`/api/pulse/websites/${websiteId}/alerts`, {
        method: "POST",
        body: JSON.stringify({
          name: form.name, metric: form.metric, condition: form.condition,
          threshold,
          windowHours,
          cooldownMinutes: Number(form.cooldownMinutes),
          ...channel,
        }),
      });
      setCreating(false);
      setForm({ name: "", metric: "pageviews", condition: "spike", threshold: "50", windowHours: "24", cooldownMinutes: "1440" });
      setChannel({ channel: "webhook", channelTarget: "", channelSecret: "" });
      setNotice(pulseT("Alert rule saved. It is checked on the scheduler interval."));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not save the alert"));
    }
  };

  const toggle = async (rule: AlertRule, enabled: boolean) => {
    try {
      await api(`/api/pulse/websites/${websiteId}/alerts`, {
        method: "PUT", body: JSON.stringify({ id: rule.id, enabled }),
      });
      setNotice(enabled ? pulseT("{0} is on.", [rule.name]) : pulseT("{0} is off.", [rule.name]));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not change the alert"));
    }
  };

  const remove = async () => {
    if (!confirmDelete) return;
    try {
      await api(`/api/pulse/websites/${websiteId}/alerts/${confirmDelete.id}`, { method: "DELETE" });
      setNotice(pulseT("{0} deleted, with its history.", [confirmDelete.name]));
      setConfirmDelete(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not delete the alert"));
    }
  };

  return (
    <>
      <PageHead title={pulseT("Alerts")}
        description={pulseT("Watch pageviews or visitors over a trailing window against the window before it. After a rule fires it stays quiet for its cooldown, so one long spike sends one message. Every check is logged.")}
        actions={(
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus size={15} />  {pulseT("New alert")}
</Button>
        )} />
      <LoadError error={error} onRetry={load} />
      <Notice text={notice} />
      <section className="card" aria-label={pulseT("Alert rules")} style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Rules")} </h2>
        {rules.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th> {pulseT("Rule")} </th><th> {pulseT("Watches")} </th><th> {pulseT("Delivers by")} </th><th> {pulseT("Last fired")} </th><th> {pulseT("Cooldown")} </th><th> {pulseT("On")} </th><th /></tr></thead>
              <tbody>
                {rules.map((rule) => (
                  <tr key={rule.id}>
                    <td><strong>{rule.name}</strong></td>
                    <td>{conditionText(rule)}</td>
                    <td>{channelLabel(rule.channel)}<div className="muted small">{rule.channelTarget}</div></td>
                    <td>{fmtDate(rule.lastFiredAt)}</td>
                    <td>
                      {cooldownText(rule.cooldownMinutes)}
                      {rule.cooldownUntil && (
                        <div className="muted small"> {pulseT("Quiet until")} {fmtDate(rule.cooldownUntil)}</div>
                      )}
                    </td>
                    <td><Toggle checked={rule.enabled} label={rule.enabled ? "On" : "Off"}
                      onChange={(value) => toggle(rule, value)} /></td>
                    <td>
                      <Button variant="quiet" size="sm" aria-label={`Delete ${rule.name}`}
                        onClick={() => setConfirmDelete(rule)}>
                        <Trash2 size={15} />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">
            <Bell size={22} style={{ display: "block", margin: "0 auto 8px" }} />
             {pulseT("No alert rules yet. Add one to hear about spikes, drops or silence.")}
</div>
        )}
      </section>
      <section className="card" aria-label={pulseT("Alert history")}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Recent checks")} </h2>
        {logs.length ? (
          <ul className="timeline">
            {logs.map((log) => (
              <li key={log.id}>
                <span className={`timeline-dot ${log.fired ? "warn" : "muted"}`} aria-hidden />
                <span>
                  <strong>{log.fired ? pulseT("Fired") : log.deliveryStatus === "cooldown" ? pulseT("Held by cooldown") : pulseT("Checked")}</strong> · {fmtDate(log.createdAt)}
                  <div className="muted small">{log.message}</div>
                  {log.fired && (
                    <div className="muted small">
                       {pulseT("Delivery by")} {channelLabel(log.channel)}: {log.delivered ? pulseT("delivered") : pulseT("not delivered")} ({log.deliveryStatus})
                    </div>
                  )}
                </span>
              </li>
            ))}
          </ul>
        ) : <div className="empty"> {pulseT("No checks recorded yet. The scheduler writes one row per check.")} </div>}
      </section>

      {creating && (
        <Dialog title={pulseT("New alert")} description={pulseT("Rules are checked on the scheduler interval. To change a rule later, delete it and create a new one.")}
          onClose={() => setCreating(false)}>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="alert-name"> {pulseT("Name")} </label>
            <input id="alert-name" className="input" value={form.name}
              placeholder={pulseT("Traffic spike")}
              onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="grid-2" style={{ marginBottom: 12 }}>
            <div className="field">
              <span className="field-label"> {pulseT("Metric")} </span>
              <CustomSelect label={pulseT("Metric")} value={form.metric}
                options={[{ value: "pageviews", label: pulseT("Pageviews") }, { value: "visitors", label: pulseT("Visitors") }]}
                onChange={(metric) => setForm({ ...form, metric })} />
            </div>
            <div className="field">
              <span className="field-label"> {pulseT("Condition")} </span>
              <CustomSelect label={pulseT("Condition")} value={form.condition} options={pulseOptions(CONDITION_OPTIONS)}
                onChange={(condition) => setForm({ ...form, condition })} />
            </div>
          </div>
          <div className="grid-2" style={{ marginBottom: 12 }}>
            <div className="field">
              <label htmlFor="alert-threshold">
                {["spike", "drop"].includes(form.condition) ? pulseT("Percent") : pulseT("Threshold")}
              </label>
              <input id="alert-threshold" className="input" inputMode="numeric"
                value={form.threshold} disabled={form.condition === "nodata"}
                onChange={(e) => setForm({ ...form, threshold: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="alert-window"> {pulseT("Window, hours")} </label>
              <input id="alert-window" className="input" inputMode="numeric"
                value={form.windowHours}
                onChange={(e) => setForm({ ...form, windowHours: e.target.value })} />
            </div>
          </div>
          <div className="field" style={{ marginBottom: 12 }}>
            <span className="field-label"> {pulseT("Cooldown")} </span>
            <CustomSelect label={pulseT("Cooldown")} value={form.cooldownMinutes} options={pulseOptions(COOLDOWN_OPTIONS)}
              onChange={(cooldownMinutes) => setForm({ ...form, cooldownMinutes })} />
            <p className="muted small" style={{ margin: "6px 0 0" }}>
               {pulseT("While the cooldown runs, checks still log but nothing is sent again.")}
</p>
          </div>
          <ChannelFields value={channel} onChange={setChannel} idPrefix="alert" />
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 8 }}>
            <Button variant="outline" onClick={() => setCreating(false)}> {pulseT("Cancel")} </Button>
            <Button variant="primary" disabled={!form.name.trim() || !channel.channelTarget.trim()}
              onClick={create}> {pulseT("Save alert")} </Button>
          </div>
        </Dialog>
      )}
      {confirmDelete && (
        <Dialog title={`Delete ${confirmDelete.name}?`}
          description={pulseT("The rule and its check history are removed.")}
          onClose={() => setConfirmDelete(null)}>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button variant="outline" onClick={() => setConfirmDelete(null)}> {pulseT("Keep it")} </Button>
            <Button variant="danger" onClick={remove}> {pulseT("Delete alert")} </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

type ReportSchedule = {
  id: string; name: string; frequency: string; channel: string;
  channelTarget: string; enabled: boolean; sendWeekday: number; sendHour: number;
  sendDayOfMonth: number; format: string;
  timezone: string; nextSendAt: string | null; lastSentAt: string | null;
};

const WEEKDAY_OPTIONS = [
  { value: "1", label: "Monday" }, { value: "2", label: "Tuesday" },
  { value: "3", label: "Wednesday" }, { value: "4", label: "Thursday" },
  { value: "5", label: "Friday" }, { value: "6", label: "Saturday" },
  { value: "0", label: "Sunday" },
];
const HOUR_OPTIONS = Array.from({ length: 24 }, (_, hour) => ({
  value: String(hour),
  label: `${String(hour).padStart(2, "0")}:00`,
}));
const TIMEZONE_OPTIONS = [
  "UTC", "Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Tokyo",
  "Australia/Sydney", "Europe/London", "Europe/Berlin", "Europe/Paris",
  "America/New_York", "America/Chicago", "America/Denver",
  "America/Los_Angeles", "America/Sao_Paulo", "Africa/Lagos",
].map((zone) => ({ value: zone, label: zone.replace(/_/g, " ") }));

function scheduleText(schedule: ReportSchedule) {
  const hour = `${String(schedule.sendHour).padStart(2, "0")}:00`;
  if (schedule.frequency === "daily") return `Daily at ${hour} ${schedule.timezone}`;
  if (schedule.frequency === "monthly") {
    return `Monthly on day ${schedule.sendDayOfMonth} at ${hour} ${schedule.timezone}`
      + (schedule.format === "pdf" ? ", PDF by email" : "");
  }
  const day = WEEKDAY_OPTIONS.find((o) => o.value === String(schedule.sendWeekday))?.label || "Monday";
  return `Weekly on ${day} at ${hour} ${schedule.timezone}`;
}
type ReportLog = {
  id: string; scheduleId: string; delivered: boolean; channel: string;
  deliveryStatus: string; createdAt: string;
  summary: { visitors?: number; pageviews?: number; days?: number };
};

export function ReportsDigestView({ websiteId }: { websiteId: string }) {
  const [schedules, setSchedules] = useState<ReportSchedule[]>([]);
  const [logs, setLogs] = useState<ReportLog[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<ReportSchedule | null>(null);
  const [sending, setSending] = useState("");
  const [form, setForm] = useState({
    name: "", frequency: "weekly", sendWeekday: "1", sendDayOfMonth: "1",
    sendHour: "9", timezone: "UTC", format: "text",
  });
  const [preview, setPreview] = useState<{
    name: string; subject: string; text: string; format?: string;
  } | null>(null);
  const [channel, setChannel] = useState<ChannelState>({
    channel: "email", channelTarget: "", channelSecret: "",
  });

  const load = useCallback(async () => {
    try {
      const data = await api<{ schedules: ReportSchedule[]; logs: ReportLog[] }>(
        `/api/pulse/websites/${websiteId}/reports`);
      setSchedules(data.schedules); setLogs(data.logs); setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load scheduled reports"));
    }
  }, [websiteId]);
  useEffect(() => { load(); }, [load]);

  const create = async () => {
    try {
      await api(`/api/pulse/websites/${websiteId}/reports`, {
        method: "POST",
        body: JSON.stringify({
          ...form,
          sendWeekday: Number(form.sendWeekday),
          sendDayOfMonth: Number(form.sendDayOfMonth),
          sendHour: Number(form.sendHour),
          format: form.frequency === "monthly" ? "pdf" : form.format,
          ...channel,
        }),
      });
      setCreating(false);
      setForm({
        name: "", frequency: "weekly", sendWeekday: "1", sendDayOfMonth: "1",
        sendHour: "9", timezone: "UTC", format: "text",
      });
      setChannel({ channel: "email", channelTarget: "", channelSecret: "" });
      setNotice(pulseT("Digest saved. It sends on its schedule, or send one now to check delivery."));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not save the digest"));
    }
  };

  const sendNow = async (schedule: ReportSchedule) => {
    setSending(schedule.id);
    try {
      const result = await api<{ delivered: boolean; deliveryStatus: string }>(
        `/api/pulse/websites/${websiteId}/reports/${schedule.id}/send`, { method: "POST" });
      setNotice(result.delivered
        ? pulseT("{0} sent by {1}.", [schedule.name, channelLabel(schedule.channel)])
        : pulseT("{0} could not be delivered: {1}. The attempt is in the history below.", [schedule.name, result.deliveryStatus]));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not send the digest"));
    } finally { setSending(""); }
  };

  const toggle = async (schedule: ReportSchedule, enabled: boolean) => {
    try {
      await api(`/api/pulse/websites/${websiteId}/reports`, {
        method: "PUT", body: JSON.stringify({ id: schedule.id, enabled }),
      });
      setNotice(enabled ? pulseT("{0} is on.", [schedule.name]) : pulseT("{0} is paused.", [schedule.name]));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not change the digest"));
    }
  };

  const showPreview = async (schedule: ReportSchedule) => {
    try {
      const data = await api<{ subject: string; text: string; format?: string }>(
        `/api/pulse/websites/${websiteId}/reports/${schedule.id}/preview`);
      setPreview({
        name: schedule.name, subject: data.subject, text: data.text,
        format: data.format,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not build the preview"));
    }
  };

  const remove = async () => {
    if (!confirmDelete) return;
    try {
      await api(`/api/pulse/websites/${websiteId}/reports`, {
        method: "DELETE", body: JSON.stringify({ id: confirmDelete.id }),
      });
      setNotice(pulseT("{0} deleted.", [confirmDelete.name]));
      setConfirmDelete(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not delete the digest"));
    }
  };

  return (
    <>
      <PageHead title={pulseT("Scheduled reports")}
        description={pulseT("Summaries for this website on the schedule you pick: daily, weekly, or a monthly PDF report branded with the site name and sent by email. Each covers visitors, pageviews, top pages, goals and revenue. Email also carries a CSV of the tables.")}
        actions={(
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus size={15} />  {pulseT("New digest")}
</Button>
        )} />
      <LoadError error={error} onRetry={load} />
      <Notice text={notice} />
      <section className="card" aria-label={pulseT("Digest schedules")} style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Digests")} </h2>
        {schedules.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th> {pulseT("Digest")} </th><th> {pulseT("Sends")} </th><th> {pulseT("Delivers by")} </th><th> {pulseT("Last sent")} </th><th> {pulseT("Next send")} </th><th> {pulseT("On")} </th><th /></tr></thead>
              <tbody>
                {schedules.map((schedule) => (
                  <tr key={schedule.id}>
                    <td>
                      <strong>{schedule.name}</strong>
                      {!schedule.enabled && <div className="muted small"> {pulseT("Paused")} </div>}
                    </td>
                    <td>{scheduleText(schedule)}</td>
                    <td>{channelLabel(schedule.channel)}<div className="muted small">{schedule.channelTarget}</div></td>
                    <td>{fmtDate(schedule.lastSentAt)}</td>
                    <td>{schedule.enabled ? fmtDate(schedule.nextSendAt) : pulseT("Paused")}</td>
                    <td><Toggle checked={schedule.enabled} label={schedule.enabled ? "On" : "Off"}
                      onChange={(value) => toggle(schedule, value)} /></td>
                    <td>
                      <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", flexWrap: "wrap" }}>
                        <Button variant="outline" size="sm" onClick={() => showPreview(schedule)}>
                           {pulseT("Preview")}
</Button>
                        {(schedule.frequency === "monthly" || schedule.format === "pdf") && (
                          <a className="btn outline sm"
                            href={`/api/pulse/websites/${websiteId}/reports/${schedule.id}/pdf`}>
                             {pulseT("Download PDF")}
</a>
                        )}
                        <Button variant="outline" size="sm" disabled={sending === schedule.id}
                          onClick={() => sendNow(schedule)}>
                          <Send size={14} />  {pulseT("Send now")}
</Button>
                        <Button variant="quiet" size="sm" aria-label={`Delete ${schedule.name}`}
                          onClick={() => setConfirmDelete(schedule)}>
                          <Trash2 size={15} />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">
            <Mail size={22} style={{ display: "block", margin: "0 auto 8px" }} />
             {pulseT("No digests yet. Add one and the summary arrives on its own.")}
</div>
        )}
      </section>
      <section className="card" aria-label={pulseT("Digest history")}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Send history")} </h2>
        {logs.length ? (
          <ul className="timeline">
            {logs.map((log) => (
              <li key={log.id}>
                <span className={`timeline-dot ${log.delivered ? "event" : ""}`} aria-hidden />
                <span>
                  <strong>{log.delivered ? pulseT("Delivered") : pulseT("Not delivered")}</strong> · {fmtDate(log.createdAt)}
                  <div className="muted small">
                     {pulseT("By")} {channelLabel(log.channel)} ({log.deliveryStatus})
                    {log.summary?.visitors !== undefined
                      ? pulseT(" · {0} visitors, {1} pageviews over {2} day{3}", [formatNumber(log.summary.visitors), formatNumber(log.summary.pageviews || 0), log.summary.days, log.summary.days === 1 ? "" : "s"])
                      : ""}
                  </div>
                </span>
              </li>
            ))}
          </ul>
        ) : <div className="empty"> {pulseT("Nothing sent yet.")} </div>}
      </section>

      {creating && (
        <Dialog title={pulseT("New digest")} onClose={() => setCreating(false)}>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="digest-name"> {pulseT("Name")} </label>
            <input id="digest-name" className="input" value={form.name}
              placeholder={pulseT("Weekly store digest")}
              onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="field" style={{ marginBottom: 12 }}>
            <span className="field-label"> {pulseT("How often")} </span>
            <CustomSelect label={pulseT("Frequency")} value={form.frequency}
              options={[
                { value: "daily", label: pulseT("Daily, last day") },
                { value: "weekly", label: pulseT("Weekly, last 7 days") },
                { value: "monthly", label: pulseT("Monthly PDF, last 30 days") },
              ]}
              onChange={(frequency) => setForm({ ...form, frequency })} />
          </div>
          <div className="grid-2" style={{ marginBottom: 12 }}>
            {form.frequency === "weekly" && (
              <div className="field">
                <span className="field-label"> {pulseT("Send on")} </span>
                <CustomSelect label={pulseT("Send weekday")} value={form.sendWeekday} options={pulseOptions(WEEKDAY_OPTIONS)}
                  onChange={(sendWeekday) => setForm({ ...form, sendWeekday })} />
              </div>
            )}
            {form.frequency === "monthly" && (
              <div className="field">
                <span className="field-label"> {pulseT("Send on day of month")} </span>
                <CustomSelect label={pulseT("Send day of month")} value={form.sendDayOfMonth}
                  options={Array.from({ length: 31 }, (_, index) => ({
                    value: String(index + 1), label: pulseT("Day {0}", [index + 1]),
                  }))}
                  onChange={(sendDayOfMonth) => setForm({ ...form, sendDayOfMonth })} />
                <p className="muted small">
                   {pulseT("Short months send on their last day. The PDF is branded with the site name and delivered by email.")}
</p>
              </div>
            )}
            <div className="field">
              <span className="field-label"> {pulseT("At hour")} </span>
              <CustomSelect label={pulseT("Send hour")} value={form.sendHour} options={pulseOptions(HOUR_OPTIONS)}
                onChange={(sendHour) => setForm({ ...form, sendHour })} />
            </div>
            <div className="field">
              <span className="field-label"> {pulseT("Timezone")} </span>
              <CustomSelect label={pulseT("Timezone")} value={form.timezone} options={pulseOptions(TIMEZONE_OPTIONS)}
                onChange={(timezone) => setForm({ ...form, timezone })} />
            </div>
          </div>
          <ChannelFields value={channel} onChange={setChannel} idPrefix="digest" />
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 8 }}>
            <Button variant="outline" onClick={() => setCreating(false)}> {pulseT("Cancel")} </Button>
            <Button variant="primary" disabled={!form.name.trim() || !channel.channelTarget.trim()}
              onClick={create}> {pulseT("Save digest")} </Button>
          </div>
        </Dialog>
      )}
      {preview && (
        <Dialog title={`Preview: ${preview.name}`}
          description={pulseT("This is the text the next send carries. Nothing has been sent.")}
          onClose={() => setPreview(null)} width={620}>
          <p className="small" style={{ marginTop: 0 }}><strong> {pulseT("Subject:")} </strong> {preview.subject}</p>
          {preview.format === "pdf" && (
            <p className="small">
               {pulseT("The email carries this summary with the branded PDF attached. Use Download PDF on the schedule to see the file itself.")}
</p>
          )}
          <pre style={{
            whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontFamily: "inherit",
            fontSize: 14, lineHeight: 1.6, margin: 0,
          }}>{preview.text}</pre>
          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 16 }}>
            <Button variant="outline" onClick={() => setPreview(null)}> {pulseT("Close")} </Button>
          </div>
        </Dialog>
      )}
      {confirmDelete && (
        <Dialog title={`Delete ${confirmDelete.name}?`}
          description={pulseT("The schedule and its send history are removed.")}
          onClose={() => setConfirmDelete(null)}>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button variant="outline" onClick={() => setConfirmDelete(null)}> {pulseT("Keep it")} </Button>
            <Button variant="danger" onClick={remove}> {pulseT("Delete digest")} </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

type LiveEvent = {
  id: string; type: string; eventName: string | null; urlPath: string | null;
  referrerDomain: string | null; browser: string | null; device: string | null;
  country: string | null; distinctId: string | null;
  properties: Record<string, unknown>; createdAt: string;
};

export function DebuggerView({ websiteId }: { websiteId: string }) {
  const [events, setEvents] = useState<LiveEvent[]>([]);
  const [paused, setPaused] = useState(false);
  const [search, setSearch] = useState("");
  const [type, setType] = useState("all");
  const [expanded, setExpanded] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [testName, setTestName] = useState("test-event");
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ limit: "25" });
      if (search.trim()) params.set("search", search.trim());
      if (type !== "all") params.set("type", type);
      setEvents(await api(`/api/pulse/websites/${websiteId}/events/live?${params}`));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load live events"));
    }
  }, [websiteId, search, type]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const timer = setInterval(() => { if (!pausedRef.current) load(); }, 5000);
    return () => clearInterval(timer);
  }, [load]);

  const sendTest = async () => {
    try {
      const res = await fetch("/api/send", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type: "event",
          payload: {
            website: websiteId, name: testName.trim() || "test-event",
            url: "/debugger-test", hostname: "debugger.local",
            title: pulseT("Debugger test"), data: { source: "live-debugger" },
          },
        }),
      });
      if (!res.ok) throw new Error("The test event was refused");
      setNotice(pulseT("Test event sent. It appears at the top of the feed."));
      setPaused(false);
      setTimeout(load, 400);
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not send the test event"));
    }
  };

  return (
    <>
      <PageHead title={pulseT("Live debugger")}
        description={pulseT("The newest pageviews and events as they arrive, refreshed every few seconds. Open one to see its full payload.")}
        actions={(
          <Button variant="outline" onClick={() => setPaused(!paused)}>
            {paused ? <Play size={15} /> : <Pause size={15} />}
            {paused ? pulseT("Resume") : pulseT("Pause")}
          </Button>
        )} />
      <LoadError error={error} onRetry={load} />
      <Notice text={notice} />
      <div className="toolbar">
        <div className="field grow">
          <label htmlFor="debugger-search"> {pulseT("Filter by event name or page")} </label>
          <input id="debugger-search" className="input" value={search}
            placeholder={pulseT("purchase or /checkout")}
            onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="field">
          <span className="field-label"> {pulseT("Type")} </span>
          <CustomSelect label={pulseT("Event type")} value={type}
            options={[
              { value: "all", label: pulseT("Pageviews and events") },
              { value: "pageview", label: pulseT("Pageviews only") },
              { value: "event", label: pulseT("Events only") },
              { value: "performance", label: pulseT("Performance only") },
            ]}
            onChange={setType} />
        </div>
      </div>
      <section className="card" aria-label={pulseT("Send a test event")} style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Send a test event")} </h2>
        <p className="muted small">
           {pulseT("Fires one custom event through the same collection endpoint your site uses, so you can watch it land here.")}
</p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div className="field" style={{ flex: 1, minWidth: 180 }}>
            <label htmlFor="test-event-name"> {pulseT("Event name")} </label>
            <input id="test-event-name" className="input" value={testName}
              onChange={(e) => setTestName(e.target.value)} />
          </div>
          <Button variant="primary" onClick={sendTest}><Send size={15} />  {pulseT("Send test event")} </Button>
        </div>
      </section>
      <section className="card" aria-label={pulseT("Live events")}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>
          {paused ? pulseT("Feed paused") : pulseT("Live feed")}
        </h2>
        {events.length ? (
          <ul className="timeline">
            {events.map((event) => (
              <li key={event.id}>
                <span className={`timeline-dot ${event.type === "event" ? "event" : ""}`} aria-hidden />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <button type="button" className="btn quiet sm"
                    style={{ padding: "0 4px", height: "auto", fontWeight: 600 }}
                    aria-expanded={expanded === event.id}
                    onClick={() => setExpanded(expanded === event.id ? "" : event.id)}>
                    {event.type === "event" ? event.eventName || pulseT("event") : event.urlPath || "/"}
                  </button>
                  <span className="muted small">
                    {" "}{event.type} · {fmtDate(event.createdAt)}
                    {event.urlPath && event.type === "event" ? ` · ${event.urlPath}` : ""}
                    {event.country ? ` · ${event.country}` : ""}
                    {event.device ? ` · ${event.device}` : ""}
                  </span>
                  {expanded === event.id && (
                    <pre className="small" style={{
                      background: "var(--sunken)", borderRadius: 12, padding: 12,
                      overflowX: "auto", margin: "8px 0 0",
                    }}>{JSON.stringify(event, null, 2)}</pre>
                  )}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="empty">
            <Radio size={22} style={{ display: "block", margin: "0 auto 8px" }} />
             {pulseT("Nothing matches yet. Send a test event, or open your site and watch it arrive.")}
</div>
        )}
      </section>
    </>
  );
}

type Experiment = {
  id: string; name: string; key: string; status: string; conversionEvent: string;
  totalExposures: number;
  variants: {
    name: string; weight: number; exposures: number; conversions: number;
    rate: number; uplift: number; pValue: number | null;
    significant: boolean; verdict: string;
  }[];
};

function verdictText(variant: Experiment["variants"][number]) {
  if (variant.verdict === "control") return "Control";
  if (variant.verdict === "not-enough-data") return "Not enough data yet";
  if (variant.verdict === "significant") return "Significant at 95%";
  return "Not significant yet";
}

export function ExperimentsView({ websiteId }: { websiteId: string }) {
  const [experiments, setExperiments] = useState<Experiment[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<Experiment | null>(null);
  const [form, setForm] = useState({
    name: "", key: "", conversionEvent: "purchase", status: "draft",
    variantA: "Control", weightA: "50", variantB: "Variant B", weightB: "50",
  });

  const load = useCallback(async () => {
    try {
      setExperiments(await api(`/api/pulse/websites/${websiteId}/experiments`));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load experiments"));
    }
  }, [websiteId]);
  useEffect(() => { load(); }, [load]);

  const create = async () => {
    try {
      await api(`/api/pulse/websites/${websiteId}/experiments`, {
        method: "POST",
        body: JSON.stringify({
          name: form.name, key: form.key, conversionEvent: form.conversionEvent,
          status: form.status,
          variants: [
            { name: form.variantA, weight: Number(form.weightA) || 50 },
            { name: form.variantB, weight: Number(form.weightB) || 50 },
          ],
        }),
      });
      setCreating(false);
      setNotice(pulseT("Experiment saved. Add the A/B script to your site and set it running when ready."));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not save the experiment"));
    }
  };

  const setStatus = async (experiment: Experiment, status: string) => {
    try {
      await api(`/api/pulse/websites/${websiteId}/experiments/${experiment.id}`, {
        method: "PUT", body: JSON.stringify({ status }),
      });
      setNotice(pulseT("{0} is now {1}.", [experiment.name, status]));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not change the experiment"));
    }
  };

  const remove = async () => {
    if (!confirmDelete) return;
    try {
      await api(`/api/pulse/websites/${websiteId}/experiments/${confirmDelete.id}`,
        { method: "DELETE" });
      setNotice(pulseT("{0} deleted. Exposure events stay in the traffic data.", [confirmDelete.name]));
      setConfirmDelete(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not delete the experiment"));
    }
  };

  return (
    <>
      <PageHead title={pulseT("Experiments")}
        description={pulseT("Split visitors between variants and count how many go on to convert. A verdict needs at least 30 exposures per variant.")}
        actions={(
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus size={15} />  {pulseT("New experiment")}
</Button>
        )} />
      <LoadError error={error} onRetry={load} />
      <Notice text={notice} />
      <section className="card" aria-label={pulseT("A/B script")} style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("On your site")} </h2>
        <p className="muted small">
           {pulseT("Add this after the tracker script. It assigns each visitor a variant, sets it on the page as a data attribute, and reports the exposure.")}
</p>
        <pre className="small" style={{
          background: "var(--sunken)", borderRadius: 12, padding: 12, overflowX: "auto", margin: 0,
        }}>{pulseT("<script defer src=\"/pulse-ab.js\" data-website-id=\"{0}\"></script>", [websiteId])}</pre>
      </section>
      {experiments.length ? experiments.map((experiment) => (
        <section className="card" key={experiment.id} aria-label={experiment.name}
          style={{ marginBottom: 16 }}>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <h2 style={{ fontSize: 16, margin: "0 0 4px" }}>{experiment.name}</h2>
              <p className="muted small" style={{ margin: 0 }}>
                 {pulseT("Key")} {experiment.key}  {pulseT("· converts on")} {experiment.conversionEvent} ·{" "}
                {formatNumber(experiment.totalExposures)}  {pulseT("exposures ·")} {experiment.status}
              </p>
            </div>
            <div className="field">
              <span className="field-label"> {pulseT("Status")} </span>
              <CustomSelect label={`Status for ${experiment.name}`} value={experiment.status}
                options={[
                  { value: "draft", label: pulseT("Draft") },
                  { value: "running", label: pulseT("Running") },
                  { value: "paused", label: pulseT("Paused") },
                ]}
                onChange={(status) => setStatus(experiment, status)} minWidth={140} />
            </div>
            <Button variant="quiet" size="sm" aria-label={`Delete ${experiment.name}`}
              onClick={() => setConfirmDelete(experiment)}>
              <Trash2 size={15} />
            </Button>
          </div>
          <div className="table-wrap" style={{ marginTop: 14 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th> {pulseT("Variant")} </th><th className="num"> {pulseT("Weight")} </th><th className="num"> {pulseT("Exposures")} </th>
                  <th className="num"> {pulseT("Conversions")} </th><th className="num"> {pulseT("Rate")} </th>
                  <th className="num"> {pulseT("Uplift")} </th><th> {pulseT("Verdict")} </th>
                </tr>
              </thead>
              <tbody>
                {experiment.variants.map((variant) => (
                  <tr key={variant.name}>
                    <td><strong>{variant.name}</strong></td>
                    <td className="num">{variant.weight}</td>
                    <td className="num">{formatNumber(variant.exposures)}</td>
                    <td className="num">{formatNumber(variant.conversions)}</td>
                    <td className="num">{variant.rate}%</td>
                    <td className="num">
                      {variant.verdict === "control" || variant.verdict === "not-enough-data" ? pulseT("No verdict yet") : `${variant.uplift >= 0 ? "+" : ""}${variant.uplift}%`}
                    </td>
                    <td>
                      {verdictText(variant)}
                      {variant.pValue !== null && (
                        <div className="muted small"> {pulseT("p =")} {variant.pValue}</div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )) : (
        <div className="card empty">
          <FlaskConical size={22} style={{ display: "block", margin: "0 auto 8px" }} />
           {pulseT("No experiments yet. Create one, add the A/B script, and set it running.")}
</div>
      )}

      {creating && (
        <Dialog title={pulseT("New experiment")} onClose={() => setCreating(false)}>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="exp-name"> {pulseT("Name")} </label>
            <input id="exp-name" className="input" value={form.name}
              placeholder={pulseT("Checkout button wording")}
              onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="grid-2" style={{ marginBottom: 12 }}>
            <div className="field">
              <label htmlFor="exp-key"> {pulseT("Key")} </label>
              <input id="exp-key" className="input" value={form.key}
                placeholder={pulseT("checkout-button")}
                onChange={(e) => setForm({ ...form, key: e.target.value })} />
              <p className="muted small"> {pulseT("Lower case letters, numbers and dashes. Used on your site.")} </p>
            </div>
            <div className="field">
              <label htmlFor="exp-conversion"> {pulseT("Conversion event")} </label>
              <input id="exp-conversion" className="input" value={form.conversionEvent}
                onChange={(e) => setForm({ ...form, conversionEvent: e.target.value })} />
            </div>
          </div>
          <div className="grid-2" style={{ marginBottom: 12 }}>
            <div className="field">
              <label htmlFor="exp-a"> {pulseT("First variant")} </label>
              <input id="exp-a" className="input" value={form.variantA}
                onChange={(e) => setForm({ ...form, variantA: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="exp-wa"> {pulseT("Weight")} </label>
              <input id="exp-wa" className="input" inputMode="numeric" value={form.weightA}
                onChange={(e) => setForm({ ...form, weightA: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="exp-b"> {pulseT("Second variant")} </label>
              <input id="exp-b" className="input" value={form.variantB}
                onChange={(e) => setForm({ ...form, variantB: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="exp-wb"> {pulseT("Weight")} </label>
              <input id="exp-wb" className="input" inputMode="numeric" value={form.weightB}
                onChange={(e) => setForm({ ...form, weightB: e.target.value })} />
            </div>
          </div>
          <div className="field" style={{ marginBottom: 12 }}>
            <span className="field-label"> {pulseT("Start as")} </span>
            <CustomSelect label={pulseT("Starting status")} value={form.status}
              options={[
                { value: "draft", label: pulseT("Draft") },
                { value: "running", label: pulseT("Running") },
                { value: "paused", label: pulseT("Paused") },
              ]}
              onChange={(status) => setForm({ ...form, status })} />
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button variant="outline" onClick={() => setCreating(false)}> {pulseT("Cancel")} </Button>
            <Button variant="primary"
              disabled={!form.name.trim() || !form.key.trim() || !form.conversionEvent.trim()}
              onClick={create}> {pulseT("Save experiment")} </Button>
          </div>
        </Dialog>
      )}
      {confirmDelete && (
        <Dialog title={`Delete ${confirmDelete.name}?`}
          description={pulseT("The experiment definition is removed. Exposure events stay in the traffic data.")}
          onClose={() => setConfirmDelete(null)}>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button variant="outline" onClick={() => setConfirmDelete(null)}> {pulseT("Keep it")} </Button>
            <Button variant="danger" onClick={remove}> {pulseT("Delete experiment")} </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
