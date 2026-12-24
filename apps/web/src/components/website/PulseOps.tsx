"use client";
import { useCallback, useEffect, useState } from "react";
import { Activity, BadgeCheck, Copy, Gauge, HeartPulse, RefreshCw, Trash2, Wallet } from "lucide-react";
import { Button, CustomSelect, Dialog, MetricList } from "@pulse/ui";
import { api, formatNumber } from "@/lib/api";
import { BarSeries, StatCells } from "@/components/AnalyticsControls";
import { formatMoney, LoadError } from "@/components/Reports";
import { Toggle } from "@/components/Shares";
import { copyText, fmtDate, Notice, PageHead, PeriodPicker } from "@/components/pulse-shared";

// Revenue tracking, Uptime, Web Vitals, Data Quality and Badge and
// Webhooks for one website.

export function downtimeText(minutes: number) {
  if (!minutes) return "No down time";
  if (minutes < 60) return `${minutes} min down`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min down` : `${hours} h down`;
}

type MoneyRow = { x: string; total: number; transactions: number; customers: number };

export function RevenueTrackingView({ websiteId }: { websiteId: string }) {
  const [days, setDays] = useState("30");
  const [currency, setCurrency] = useState("");
  const [data, setData] = useState<{
    currency: string; siteCurrency: string; currencies: string[];
    total: { value: number; prev: number };
    transactions: { value: number; prev: number };
    customers: { value: number }; visitors: { value: number };
    averageOrderValue: { value: number }; revenuePerVisitor: { value: number };
    chart: { x: string; total: number; transactions: number }[];
    byPage: MoneyRow[]; byReferrer: MoneyRow[]; byEvent: MoneyRow[];
  } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async (nextCurrency?: string) => {
    try {
      const params = new URLSearchParams({ days });
      if (nextCurrency) params.set("currency", nextCurrency);
      const result = await api<NonNullable<typeof data>>(
        `/api/pulse/websites/${websiteId}/revenue?${params}`);
      setData(result);
      setCurrency(result.currency);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load revenue");
    }
  }, [websiteId, days]);
  useEffect(() => { load(); }, [load]);

  const saveCurrency = async (value: string) => {
    try {
      await api(`/api/pulse/websites/${websiteId}/revenue`, {
        method: "PUT", body: JSON.stringify({ currency: value }),
      });
      setNotice(`Site currency saved as ${value}. New revenue without a currency uses it as the reporting default.`);
      load(value);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the currency");
    }
  };

  const money = (value: number) => data ? formatMoney(value, data.currency) : "";
  const rows = (list: MoneyRow[]) => list.map((row) => ({ label: row.x, value: Math.round(row.total) }));
  return (
    <>
      <PageHead title="Revenue tracking"
        description="Revenue sent with purchase events, by day, page and referrer. Set the site currency once and reports default to it."
        actions={(
          <>
            {data && (
              <CustomSelect label="Currency" value={currency} minWidth={120}
                options={[...new Set([data.siteCurrency, ...data.currencies])].map((code) => ({
                  value: code, label: code,
                }))}
                onChange={(value) => load(value)} />
            )}
            <PeriodPicker value={days} onChange={setDays} />
          </>
        )} />
      <LoadError error={error} onRetry={() => load()} />
      <Notice text={notice} />
      {!data && !error && <div className="card empty">Adding up revenue</div>}
      {data && (
        <>
          <StatCells cells={[
            { label: `Revenue (${data.currency})`, value: money(data.total.value), hint: `was ${money(data.total.prev)}` },
            { label: "Transactions", value: formatNumber(data.transactions.value), hint: `was ${formatNumber(data.transactions.prev)}` },
            { label: "Average order", value: money(data.averageOrderValue.value) },
            { label: "Per visitor", value: money(data.revenuePerVisitor.value), hint: `${formatNumber(data.visitors.value)} visitors` },
          ]} />
          <section className="card" aria-label="Revenue by day" style={{ marginBottom: 16 }}>
            <h2 style={{ fontSize: 16, marginTop: 0 }}>Revenue by day</h2>
            <BarSeries label={`Daily revenue in ${data.currency}`}
              data={data.chart.map((point) => ({ x: point.x, value: point.total }))}
              format={(value) => formatMoney(value, data.currency)} />
          </section>
          <div className="grid-2" style={{ marginBottom: 16 }}>
            <section className="card" aria-label="Revenue by page">
              <h2 style={{ fontSize: 16, marginTop: 0 }}>By page</h2>
              <MetricList rows={rows(data.byPage)} emptyText="No revenue in this period" />
            </section>
            <section className="card" aria-label="Revenue by referrer">
              <h2 style={{ fontSize: 16, marginTop: 0 }}>By referrer</h2>
              <MetricList rows={rows(data.byReferrer)} emptyText="No revenue in this period" />
            </section>
          </div>
          <div className="grid-2">
            <section className="card" aria-label="Revenue by event">
              <h2 style={{ fontSize: 16, marginTop: 0 }}>By event</h2>
              <MetricList rows={rows(data.byEvent)} emptyText="No revenue in this period" />
            </section>
            <section className="card" aria-label="Site currency">
              <h2 style={{ fontSize: 16, marginTop: 0 }}>Site currency</h2>
              <p className="muted small">
                Saved as {data.siteCurrency}. Pick a currency above to read the report in it,
                or save the current one as the site default.
              </p>
              <Button variant="outline" disabled={currency === data.siteCurrency}
                onClick={() => saveCurrency(currency)}>
                <Wallet size={15} /> Save {currency} as site currency
              </Button>
              <p className="muted small" style={{ marginBottom: 0 }}>
                Send revenue with an event: pulse.track(&quot;purchase&quot;, {"{ revenue: 49, currency: \"USD\" }"}).
              </p>
            </section>
          </div>
        </>
      )}
    </>
  );
}

type UptimeData = {
  monitor: {
    enabled: boolean; url: string; intervalMinutes: number;
    notifyWebhookUrl: string | null; lastCheckedAt: string | null;
  } | null;
  state: string; uptime24h: number | null; uptime30d: number | null;
  downtime24hMinutes: number; downtime30dMinutes: number;
  currentDownSince: string | null;
  checks: {
    id: string; up: boolean; status: number | null; responseMs: number | null;
    error: string | null; createdAt: string;
  }[];
  incidents: {
    id: string; startedAt: string; endedAt: string | null; notified: boolean;
    durationMinutes: number;
  }[];
  probe?: { up: boolean; status: number | null; responseMs: number; error: string | null } | null;
};

export function UptimeView({ websiteId }: { websiteId: string }) {
  const [data, setData] = useState<UptimeData | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ url: "", intervalMinutes: "5", notifyWebhookUrl: "", enabled: true });

  const load = useCallback(async () => {
    try {
      const result = await api<UptimeData>(`/api/pulse/websites/${websiteId}/uptime`);
      setData(result);
      if (result.monitor) {
        setForm({
          url: result.monitor.url,
          intervalMinutes: String(result.monitor.intervalMinutes),
          notifyWebhookUrl: result.monitor.notifyWebhookUrl || "",
          enabled: result.monitor.enabled,
        });
      }
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load uptime");
    }
  }, [websiteId]);
  useEffect(() => { load(); }, [load]);

  const save = async (probeNow: boolean) => {
    setBusy(true);
    try {
      const result = await api<UptimeData>(`/api/pulse/websites/${websiteId}/uptime`, {
        method: "PUT",
        body: JSON.stringify({
          url: form.url, intervalMinutes: Number(form.intervalMinutes) || 5,
          notifyWebhookUrl: form.notifyWebhookUrl || null,
          enabled: form.enabled, probeNow,
        }),
      });
      setData(result);
      setNotice(result.probe
        ? result.probe.up
          ? `Probe answered HTTP ${result.probe.status} in ${result.probe.responseMs} ms.`
          : `Probe failed: ${result.probe.error || `HTTP ${result.probe.status}`}. An incident is open.`
        : "Monitor saved. Checks run on the scheduler interval.");
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the monitor");
    } finally { setBusy(false); }
  };

  const stateLabel = data?.state === "up" ? "Up"
    : data?.state === "down" ? "Down"
      : data?.state === "not-monitored" ? "Not monitored" : "No checks yet";
  return (
    <>
      <PageHead title="Uptime"
        description="One monitor per website. It probes the URL on its interval, opens an incident when the site stops answering, and can notify a webhook." />
      <LoadError error={error} onRetry={load} />
      <Notice text={notice} />
      {data && (
        <StatCells cells={[
          { label: "Current state", value: stateLabel, hint: data.monitor?.lastCheckedAt ? `checked ${fmtDate(data.monitor.lastCheckedAt)}` : "no checks yet" },
          { label: "Uptime, 24 hours", value: data.uptime24h === null ? "No data" : `${data.uptime24h}%` },
          { label: "Uptime, 30 days", value: data.uptime30d === null ? "No data" : `${data.uptime30d}%` },
          { label: "Down time, 24 hours", value: downtimeText(data.downtime24hMinutes) },
          { label: "Down time, 30 days", value: downtimeText(data.downtime30dMinutes),
            hint: data.currentDownSince
              ? `down since ${fmtDate(data.currentDownSince)}`
              : `${formatNumber(data.incidents.length)} incidents recorded` },
        ]} />
      )}
      <div className="grid-2" style={{ marginBottom: 16 }}>
        <section className="card" aria-label="Monitor settings">
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Monitor</h2>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="uptime-url">URL to probe</label>
            <input id="uptime-url" className="input" value={form.url}
              placeholder="https://example.com/"
              onChange={(e) => setForm({ ...form, url: e.target.value })} />
            <p className="muted small">
              Addresses inside this network are refused unless local sinks are allowed on the server.
            </p>
          </div>
          <div className="field" style={{ marginBottom: 12 }}>
            <span className="field-label">Check every</span>
            <CustomSelect label="Check interval" value={form.intervalMinutes}
              options={[
                { value: "1", label: "1 minute" }, { value: "5", label: "5 minutes" },
                { value: "15", label: "15 minutes" }, { value: "30", label: "30 minutes" },
                { value: "60", label: "1 hour" },
              ]}
              onChange={(intervalMinutes) => setForm({ ...form, intervalMinutes })} />
          </div>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="uptime-notify">Notify webhook (optional)</label>
            <input id="uptime-notify" className="input" value={form.notifyWebhookUrl}
              placeholder="https://example.com/hook"
              onChange={(e) => setForm({ ...form, notifyWebhookUrl: e.target.value })} />
          </div>
          <Toggle checked={form.enabled} label={form.enabled ? "Monitor on" : "Monitor off"}
            onChange={(enabled) => setForm({ ...form, enabled })} />
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
            <Button variant="primary" disabled={busy || !form.url.trim()} onClick={() => save(false)}>
              Save monitor
            </Button>
            <Button variant="outline" disabled={busy || !form.url.trim()} onClick={() => save(true)}>
              <RefreshCw size={15} /> Save and probe now
            </Button>
          </div>
        </section>
        <section className="card" aria-label="Incidents">
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Incidents</h2>
          {data?.incidents.length ? (
            <ul className="timeline">
              {data.incidents.map((incident) => (
                <li key={incident.id}>
                  <span className="timeline-dot warn" aria-hidden />
                  <span>
                    Down from {fmtDate(incident.startedAt)}
                    <div className="muted small">
                      {incident.endedAt
                        ? `Recovered ${fmtDate(incident.endedAt)} · ${downtimeText(incident.durationMinutes)}`
                        : `Still open · ${downtimeText(incident.durationMinutes)} so far`}
                      {incident.notified ? " · webhook notified" : ""}
                    </div>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="empty">
              <HeartPulse size={22} style={{ display: "block", margin: "0 auto 8px" }} />
              No incidents recorded.
            </div>
          )}
        </section>
      </div>
      <section className="card" aria-label="Recent checks">
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Recent checks</h2>
        {data?.checks.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>When</th><th>Result</th><th className="num">Response</th></tr></thead>
              <tbody>
                {data.checks.slice(0, 15).map((check) => (
                  <tr key={check.id}>
                    <td>{fmtDate(check.createdAt)}</td>
                    <td>{check.up ? `Up, HTTP ${check.status}` : `Down${check.error ? `, ${check.error}` : ""}`}</td>
                    <td className="num">{check.responseMs === null ? "" : `${check.responseMs} ms`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="empty">No checks yet. Save the monitor and probe now to record the first one.</div>}
      </section>
    </>
  );
}

type VitalSummary = {
  metric: string; samples: number; p50: number; p75: number; p95: number;
  average: number; rating: string;
};
type VitalPage = {
  path: string; samples: number;
  lcp: { average: number; p75: number }; inp: { average: number; p75: number };
  cls: { average: number; p75: number }; fcp: { average: number; p75: number };
  ttfb: { average: number; p75: number };
};

const VITAL_LABELS: Record<string, string> = {
  lcp: "Largest contentful paint", inp: "Interaction to next paint",
  cls: "Layout shift", fcp: "First contentful paint", ttfb: "Time to first byte",
};
const VITAL_GOOD: Record<string, number> = { lcp: 2500, inp: 200, cls: 0.1, fcp: 1800, ttfb: 800 };
const VITAL_POOR: Record<string, number> = { lcp: 4000, inp: 500, cls: 0.25, fcp: 3000, ttfb: 1800 };

function vitalCell(metric: string, value: number) {
  if (!value) return <span className="muted">No data</span>;
  const color = value <= VITAL_GOOD[metric] ? "var(--success-text)"
    : value <= VITAL_POOR[metric] ? "var(--warn-text)" : "var(--danger-text)";
  const text = metric === "cls" ? value.toFixed(3) : `${formatNumber(value)} ms`;
  return <span style={{ color, fontWeight: 600 }}>{text}</span>;
}

type SlowPage = {
  rank: number; path: string; samples: number;
  lcpP50: number; lcpP75: number; lcpP95: number; lcpAverage: number;
  inpP75: number; clsP75: number; ttfbP75: number; rating: string;
};

export function VitalsView({ websiteId }: { websiteId: string }) {
  const [days, setDays] = useState("30");
  const [minSamples, setMinSamples] = useState("5");
  const [data, setData] = useState<{
    summary: VitalSummary[]; pages: VitalPage[]; slowPages: SlowPage[];
  } | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setData(await api(
        `/api/pulse/websites/${websiteId}/vitals?days=${days}&minSamples=${minSamples}`));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load web vitals");
    }
  }, [websiteId, days, minSamples]);
  useEffect(() => { load(); }, [load]);
  return (
    <>
      <PageHead title="Web vitals"
        description="How fast pages feel to real visitors. The p75 reading is the one to watch: three quarters of visits were at least this good."
        actions={<PeriodPicker value={days} onChange={setDays} />} />
      <LoadError error={error} onRetry={load} />
      {!data && !error && <div className="card empty">Reading performance events</div>}
      {data && (
        <>
          <StatCells cells={data.summary.map((vital) => ({
            label: `${vital.metric.toUpperCase()} p75`,
            value: vital.metric === "cls" ? vital.p75.toFixed(3) : `${formatNumber(vital.p75)} ms`,
            hint: vital.samples ? `${vital.rating.replace("-", " ")} · ${formatNumber(vital.samples)} samples` : "no samples",
          }))} />
          <section className="card" aria-label="Slowest pages by LCP" style={{ marginBottom: 16 }}>
            <div style={{
              display: "flex", justifyContent: "space-between", gap: 12,
              flexWrap: "wrap", alignItems: "center",
            }}>
              <h2 style={{ fontSize: 16, marginTop: 0 }}>Slowest pages by LCP</h2>
              <CustomSelect label="Minimum samples" value={minSamples}
                options={[
                  { value: "1", label: "At least 1 sample" },
                  { value: "5", label: "At least 5 samples" },
                  { value: "10", label: "At least 10 samples" },
                  { value: "25", label: "At least 25 samples" },
                ]}
                onChange={setMinSamples} />
            </div>
            <p className="muted small">
              Ranked by LCP p75, slowest first. Pages with too few samples are
              left out so one slow visit does not top the list.
            </p>
            {data.slowPages?.length ? (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th className="num">#</th><th>Page</th>
                      <th className="num">Samples</th>
                      <th className="num">LCP p50</th><th className="num">LCP p75</th>
                      <th className="num">LCP p95</th><th className="num">INP p75</th>
                      <th className="num">CLS p75</th><th>Rating</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.slowPages.map((page) => (
                      <tr key={page.path}>
                        <td className="num">{page.rank}</td>
                        <td>{page.path}</td>
                        <td className="num">{formatNumber(page.samples)}</td>
                        <td className="num">{formatNumber(page.lcpP50)} ms</td>
                        <td className="num">{vitalCell("lcp", page.lcpP75)}</td>
                        <td className="num">{formatNumber(page.lcpP95)} ms</td>
                        <td className="num">{vitalCell("inp", page.inpP75)}</td>
                        <td className="num">{vitalCell("cls", page.clsP75)}</td>
                        <td>{page.rating.replace("-", " ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty">
                No page has enough LCP samples in this period at this minimum.
              </div>
            )}
          </section>
          <section className="card" aria-label="Vitals by page" style={{ marginBottom: 16 }}>
            <h2 style={{ fontSize: 16, marginTop: 0 }}>By page, p75</h2>
            {data.pages.length ? (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Page</th><th className="num">Samples</th>
                      {["lcp", "inp", "cls", "fcp", "ttfb"].map((metric) => (
                        <th key={metric} className="num" title={VITAL_LABELS[metric]}>
                          {metric.toUpperCase()}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.pages.map((page) => (
                      <tr key={page.path}>
                        <td>{page.path}</td>
                        <td className="num">{formatNumber(page.samples)}</td>
                        {(["lcp", "inp", "cls", "fcp", "ttfb"] as const).map((metric) => (
                          <td key={metric} className="num">{vitalCell(metric, page[metric].p75)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty">
                <Gauge size={22} style={{ display: "block", margin: "0 auto 8px" }} />
                No performance events in this period. Add the vitals script below to start collecting.
              </div>
            )}
            <p className="muted small" style={{ marginBottom: 0 }}>
              Green is within the good threshold, amber needs work, red is poor.
              Averages and p50 and p95 readings are on the Performance screen.
            </p>
          </section>
          <section className="card" aria-label="Vitals script">
            <h2 style={{ fontSize: 16, marginTop: 0 }}>Collect vitals</h2>
            <p className="muted small">Add this after the tracker script on your site.</p>
            <pre className="small" aria-label="New deploy token" style={{
              background: "var(--sunken)", borderRadius: 12, padding: 12, overflowX: "auto", margin: 0,
            }}>{`<script defer src="/pulse-vitals.js" data-website-id="${websiteId}"></script>`}</pre>
          </section>
        </>
      )}
    </>
  );
}

export function QualityView({ websiteId }: { websiteId: string }) {
  const [days, setDays] = useState("30");
  const [bot, setBot] = useState<{
    filterBots: boolean; botPageviews30d: number; totalPageviews30d: number;
    botSharePct: number; botVisitors30d: number;
  } | null>(null);
  const [botNotice, setBotNotice] = useState("");
  const [botError, setBotError] = useState("");
  const [data, setData] = useState<{
    brokenPages: { path: string; referrer: string | null; views: number; visitors: number }[];
    bounceHeavy: { x: string; y: number; visits: number; bounceRate: number }[];
    spamReferrers: { referrer: string; views: number }[];
    checks: { label: string; value: number; detail: string }[];
  } | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setData(await api(`/api/pulse/websites/${websiteId}/quality?days=${days}`));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load data quality");
    }
  }, [websiteId, days]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    api<NonNullable<typeof bot>>(`/api/pulse/websites/${websiteId}/bot-filter`)
      .then(setBot)
      .catch((err) => setBotError(
        `Bot filter state could not be loaded: ${err instanceof Error ? err.message : "the server did not answer"}`));
  }, [websiteId]);
  const toggleBots = async (filterBots: boolean) => {
    try {
      setBot(await api(`/api/pulse/websites/${websiteId}/bot-filter`, {
        method: "PUT", body: JSON.stringify({ filterBots }),
      }));
      setBotNotice(filterBots
        ? "Bot traffic is filtered out of reports again."
        : "Bot traffic now counts in reports. Past bot visits are included too.");
      setBotError("");
      load();
    } catch (err) {
      setBotError(err instanceof Error ? err.message : "Could not change the bot filter");
    }
  };
  return (
    <>
      <PageHead title="Data quality"
        description="Things that quietly distort the numbers: likely broken pages, bounce-heavy pages and known spam referrers."
        actions={<PeriodPicker value={days} onChange={setDays} />} />
      <LoadError error={error} onRetry={load} />
      <Notice text={botNotice} />
      {botError && <p className="error-text">{botError}</p>}
      {bot && (
        <section className="card" aria-label="Bot traffic filter" style={{ marginBottom: 16 }}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Bot traffic</h2>
          <p className="muted small">
            Visits from known bot and crawler user agents are recorded and
            flagged. While the filter is on they stay out of reports.
            Turning it off counts them, including bot visits already recorded.
            In the last 30 days, {formatNumber(bot.botPageviews30d)} of{" "}
            {formatNumber(bot.totalPageviews30d)} pageviews ({bot.botSharePct}%)
            came from {formatNumber(bot.botVisitors30d)} flagged bot visitors.
          </p>
          <Toggle checked={bot.filterBots}
            label={bot.filterBots ? "Bot filter on" : "Bot filter off"}
            onChange={toggleBots} />
        </section>
      )}
      {!data && !error && <div className="card empty">Checking the data</div>}
      {data && (
        <>
          <StatCells cells={data.checks.map((check) => ({
            label: check.label, value: formatNumber(check.value),
          }))} />
          <section className="card" aria-label="Check details" style={{ marginBottom: 16 }}>
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {data.checks.map((check) => (
                <li key={check.label}><strong>{check.label}:</strong> {check.detail}</li>
              ))}
            </ul>
          </section>
          <div className="grid-2" style={{ marginBottom: 16 }}>
            <section className="card" aria-label="Likely broken pages">
              <h2 style={{ fontSize: 16, marginTop: 0 }}>Likely broken pages</h2>
              {data.brokenPages.length ? (
                <div className="table-wrap">
                  <table className="data-table" style={{ minWidth: 0 }}>
                    <thead><tr><th>Page</th><th>Came from</th><th className="num">Views</th></tr></thead>
                    <tbody>
                      {data.brokenPages.map((row, index) => (
                        <tr key={`${row.path}-${index}`}>
                          <td>{row.path}</td>
                          <td>{row.referrer || "Direct"}</td>
                          <td className="num">{formatNumber(row.views)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <div className="empty">Nothing that looks like a not-found page.</div>}
            </section>
            <section className="card" aria-label="Spam referrers">
              <h2 style={{ fontSize: 16, marginTop: 0 }}>Spam referrers</h2>
              {data.spamReferrers.length ? (
                <MetricList rows={data.spamReferrers.map((row) => ({
                  label: row.referrer, value: row.views,
                }))} />
              ) : <div className="empty">No known referral-spam domains in this period.</div>}
              <p className="muted small" style={{ marginBottom: 0 }}>
                Matched against a short list of known referral-spam domains.
                Unlisted spam will not appear here.
              </p>
            </section>
          </div>
          <section className="card" aria-label="Bounce-heavy pages">
            <h2 style={{ fontSize: 16, marginTop: 0 }}>Bounce-heavy pages</h2>
            <p className="muted small">
              Pages where at least 80% of visits saw nothing else, with at least 5 visits.
              Some are fine, like a contact page. The rest may be missing a next step.
            </p>
            {data.bounceHeavy.length ? (
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr><th>Page</th><th className="num">Views</th><th className="num">Visits</th><th className="num">Bounce rate</th></tr></thead>
                  <tbody>
                    {data.bounceHeavy.map((row) => (
                      <tr key={row.x}>
                        <td>{row.x}</td>
                        <td className="num">{formatNumber(row.y)}</td>
                        <td className="num">{formatNumber(row.visits)}</td>
                        <td className="num">{row.bounceRate}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <div className="empty">No bounce-heavy pages in this period.</div>}
          </section>
        </>
      )}
    </>
  );
}

type WebhookData = {
  badge: { enabled: boolean; token: string | null; revenueCurrency: string };
  webhook: {
    url: string; events: string[]; secret: string | null;
    hasSecret: boolean; enabled: boolean;
  } | null;
  deliveries: {
    id: string; eventType: number; eventName: string | null; urlPath: string | null;
    ok: boolean; status: number | null; error: string | null; createdAt: string;
  }[];
};

export function BadgeWebhooksView({ websiteId }: { websiteId: string }) {
  const [data, setData] = useState<WebhookData | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({ url: "", secret: "", enabled: true, events: "both" });
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [deploy, setDeploy] = useState<{
    configured: boolean; tokenCreatedAt: string | null;
    recent: { id: string; note: string; date: string }[];
    token?: string;
  } | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [statusPage, setStatusPage] = useState<{
    enabled: boolean; slug: string | null; monitored: boolean;
    monitorEnabled: boolean; lastCheckedAt: string | null;
  } | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await api<WebhookData>(`/api/pulse/websites/${websiteId}/webhooks`);
      setData(result);
      if (result.webhook) {
        setForm({
          url: result.webhook.url, secret: result.webhook.secret || "",
          enabled: result.webhook.enabled,
          events: result.webhook.events.length === 2 ? "both" : result.webhook.events[0] || "both",
        });
      }
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load badge and webhooks");
    }
  }, [websiteId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    api<NonNullable<typeof deploy>>(`/api/pulse/websites/${websiteId}/deploy-token`)
      .then(setDeploy)
      .catch((err) => setError(
        `Deploy marker could not be loaded: ${err instanceof Error ? err.message : "the server did not answer"}`));
    api<NonNullable<typeof statusPage>>(`/api/pulse/websites/${websiteId}/status-page`)
      .then(setStatusPage)
      .catch((err) => setError(
        `Status page settings could not be loaded: ${err instanceof Error ? err.message : "the server did not answer"}`));
  }, [websiteId]);

  const changeStatusPage = async (action: string, message: string) => {
    try {
      setStatusPage(await api(`/api/pulse/websites/${websiteId}/status-page`, {
        method: "PUT", body: JSON.stringify({ action }),
      }));
      setNotice(message);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not change the status page");
    }
  };

  const save = async (payload: Record<string, unknown>, message: string) => {
    try {
      setData(await api(`/api/pulse/websites/${websiteId}/webhooks`, {
        method: "PUT", body: JSON.stringify(payload),
      }));
      setNotice(message);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
    }
  };

  const copy = async (text: string, label: string) => {
    setNotice(await copyText(text)
      ? `${label} copied.`
      : `Copy did not work in this browser. Copy this ${label.toLowerCase()} by hand: ${text}`);
  };

  // Set after mount so the first client render matches the server.
  const [origin, setOrigin] = useState("");
  useEffect(() => { setOrigin(window.location.origin); }, []);
  const badgeUrl = data?.badge.token
    ? `${origin}/api/pulse/badge/${websiteId}?token=${data.badge.token}` : "";
  const statusUrl = data?.badge.token
    ? `${origin}/status/${websiteId}?token=${data.badge.token}` : "";

  return (
    <>
      <PageHead title="Badge, status and webhooks"
        description="A visitors badge, a public status page you switch on per website, and real-time forwarding of pageviews and events to your own endpoint." />
      <LoadError error={error} onRetry={load} />
      <Notice text={notice} />
      <div className="grid-2" style={{ marginBottom: 16 }}>
        <section className="card" aria-label="Visitors badge">
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Visitors badge</h2>
          <p className="muted small">
            Shows visitors today as an image you can put anywhere. The token in the
            address is the only key, so treat the full address as private until you publish it.
          </p>
          <Toggle checked={Boolean(data?.badge.enabled)}
            label={data?.badge.enabled ? "Badge on" : "Badge off"}
            onChange={(enabled) => save({ badgeEnabled: enabled },
              enabled ? "Badge is on." : "Badge and status page are off.")} />
          {data?.badge.enabled && badgeUrl && (
            <div style={{ marginTop: 14 }}>
              {/* The badge is served by this app, so a plain image is the honest preview. */}
              <img src={badgeUrl} alt="Visitors today badge" height={28} />
              <div className="field" style={{ marginTop: 12 }}>
                <label htmlFor="badge-url">Badge address</label>
                <pre className="small" style={{ background: "var(--sunken)", borderRadius: 12, padding: 12, margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-all" }}>{badgeUrl}</pre>
              </div>
              <div className="field" style={{ marginTop: 12 }}>
                <label htmlFor="status-url">Older token status address</label>
                <pre className="small" style={{ background: "var(--sunken)", borderRadius: 12, padding: 12, margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-all" }}>{statusUrl}</pre>
                <p className="muted small">
                  Kept for addresses already published. The public status page
                  below is separate and does not need this token.
                </p>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Button variant="outline" size="sm" onClick={() => copy(badgeUrl, "Badge address")}>
                  <Copy size={14} /> Copy badge
                </Button>
                <Button variant="outline" size="sm" onClick={() => copy(statusUrl, "Status page address")}>
                  <Copy size={14} /> Copy token address
                </Button>
                <Button variant="quiet" size="sm"
                  onClick={() => save({ rotateBadgeToken: true },
                    "New token issued. Old badge and status addresses stop working.")}>
                  <RefreshCw size={14} /> Rotate token
                </Button>
              </div>
            </div>
          )}
          {!data?.badge.enabled && (
            <div className="empty" style={{ padding: "18px 8px" }}>
              <BadgeCheck size={22} style={{ display: "block", margin: "0 auto 8px" }} />
              Turn the badge on to get its address.
            </div>
          )}
        </section>
        <section className="card" aria-label="Event webhook">
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Event webhook</h2>
          <p className="muted small">
            Each accepted pageview or event is posted as JSON. With a secret set,
            deliveries carry an x-pulse-signature header you can verify.
          </p>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="webhook-url">Endpoint URL</label>
            <input id="webhook-url" className="input" value={form.url}
              placeholder="https://example.com/hook"
              onChange={(e) => setForm({ ...form, url: e.target.value })} />
          </div>
          <div className="field" style={{ marginBottom: 12 }}>
            <span className="field-label">Forward</span>
            <CustomSelect label="Events to forward" value={form.events}
              options={[
                { value: "both", label: "Pageviews and events" },
                { value: "pageview", label: "Pageviews only" },
                { value: "event", label: "Events only" },
              ]}
              onChange={(events) => setForm({ ...form, events })} />
          </div>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="webhook-secret">Signing secret (optional)</label>
            <input id="webhook-secret" className="input" type="password" autoComplete="off"
              value={form.secret}
              placeholder={data?.webhook?.hasSecret ? "Saved, leave as is to keep it" : "Shared secret"}
              onChange={(e) => setForm({ ...form, secret: e.target.value })} />
          </div>
          <Toggle checked={form.enabled} label={form.enabled ? "Forwarding on" : "Forwarding off"}
            onChange={(enabled) => setForm({ ...form, enabled })} />
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
            <Button variant="primary" disabled={!form.url.trim()}
              onClick={() => save({
                url: form.url,
                events: form.events === "both" ? ["pageview", "event"] : [form.events],
                secret: form.secret || null, enabled: form.enabled,
              }, "Webhook saved. New pageviews and events will be forwarded.")}>
              Save webhook
            </Button>
            {data?.webhook && (
              <Button variant="danger" onClick={() => setConfirmRemove(true)}>
                <Trash2 size={15} /> Remove
              </Button>
            )}
          </div>
        </section>
      </div>
      <section className="card" aria-label="Public status page" style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Public status page</h2>
        <p className="muted small">
          Anyone with the address can see whether this site is up, its 24 hour
          and 30 day uptime, down time and incident times. Visitor numbers,
          the monitor address and probe errors are not shown. It stays off
          until you switch it on, and the address carries a random suffix.
        </p>
        <Toggle checked={Boolean(statusPage?.enabled)}
          label={statusPage?.enabled ? "Status page on" : "Status page off"}
          onChange={(enabled) => changeStatusPage(
            enabled ? "enable" : "disable",
            enabled ? "Public status page is on." : "Public status page is off. Its address now returns not found.",
          )} />
        {statusPage?.enabled && statusPage.slug && (
          <div style={{ marginTop: 14 }}>
            <div className="field" style={{ marginBottom: 12 }}>
              <label htmlFor="public-status-url">Public address</label>
              <pre className="small" style={{
                background: "var(--sunken)", borderRadius: 12, padding: 12, margin: 0,
                whiteSpace: "pre-wrap", wordBreak: "break-all",
              }}>{`${origin}/status/${statusPage.slug}`}</pre>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Button variant="outline" size="sm"
                onClick={() => copy(`${origin}/status/${statusPage.slug}`, "Status page address")}>
                <Copy size={14} /> Copy status page
              </Button>
              <Button variant="quiet" size="sm"
                onClick={() => changeStatusPage("rotate", "New status address issued. The old one stops working.")}>
                <RefreshCw size={14} /> Rotate address
              </Button>
            </div>
          </div>
        )}
        <p className="muted small" style={{ marginBottom: 0 }}>
          {statusPage?.monitored
            ? statusPage.monitorEnabled
              ? `Built from the uptime monitor${statusPage.lastCheckedAt ? `, last checked ${fmtDate(statusPage.lastCheckedAt)}` : ""}.`
              : "The uptime monitor is paused, so the page shows the last checks recorded."
            : "No uptime monitor is set for this website yet, so the page will say not monitored. Set one on the Uptime screen."}
        </p>
      </section>
      <section className="card" aria-label="Deploy annotations" style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Deploy annotations</h2>
        <p className="muted small">
          Your deploy step can post here after a release and Pulse adds a
          marker to the traffic chart. The token is shown once when issued
          and stored hashed. Send it in the Authorization header, never in
          the address.
        </p>
        {deploy?.token && (
          <div className="field" style={{ marginBottom: 12 }}>
            <span className="field-label">New deploy token, copy it now</span>
            <pre className="small" style={{
              background: "var(--sunken)", borderRadius: 12, padding: 12, margin: 0,
              whiteSpace: "pre-wrap", overflowWrap: "anywhere",
            }}>{deploy.token}</pre>
          </div>
        )}
        <p className="small">
          {deploy?.configured
            ? `Token issued ${fmtDate(deploy.tokenCreatedAt)}.`
            : "No deploy token yet."}
        </p>
        <pre className="small" style={{
          background: "var(--sunken)", borderRadius: 12, padding: 12,
          overflowX: "auto", margin: "0 0 12px", whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
        }}>{`curl -X POST ${origin}/api/pulse/websites/${websiteId}/deploy-annotation \\
  -H "Authorization: Bearer <deploy-token>" \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: <deploy-id>" \\
  -d '{"note":"Deploy","version":"1.4.0"}'`}</pre>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Button variant="primary" onClick={async () => {
            try {
              setDeploy(await api(`/api/pulse/websites/${websiteId}/deploy-token`,
                { method: "POST" }));
              setNotice("New deploy token issued. Any older token stops working.");
              setError("");
            } catch (err) {
              setError(err instanceof Error ? err.message : "Could not issue a token");
            }
          }}>
            {deploy?.configured ? "Rotate deploy token" : "Issue deploy token"}
          </Button>
          {deploy?.configured && (
            <Button variant="danger" onClick={() => setConfirmRevoke(true)}>
              Revoke token
            </Button>
          )}
        </div>
        {deploy?.recent.length ? (
          <>
            <h3 style={{ fontSize: 14, marginTop: 16 }}>Recent deploy markers</h3>
            <ul className="timeline">
              {deploy.recent.map((row) => (
                <li key={row.id}>
                  <span className="timeline-dot event" aria-hidden />
                  <span>{row.note}
                    <div className="muted small">{fmtDate(row.date)}</div>
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="muted small" style={{ marginBottom: 0 }}>
            No deploy markers yet. They appear here and on the overview chart.
          </p>
        )}
      </section>
      <section className="card" aria-label="Delivery log">
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Recent deliveries</h2>
        {data?.deliveries.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>When</th><th>Event</th><th>Page</th><th>Result</th></tr></thead>
              <tbody>
                {data.deliveries.map((row) => (
                  <tr key={row.id}>
                    <td>{fmtDate(row.createdAt)}</td>
                    <td>{row.eventType === 1 ? "pageview" : row.eventName || "event"}</td>
                    <td>{row.urlPath || ""}</td>
                    <td>{row.ok ? `Delivered, HTTP ${row.status}` : row.error || `HTTP ${row.status}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">
            <Activity size={22} style={{ display: "block", margin: "0 auto 8px" }} />
            No deliveries yet. They appear here as pageviews and events arrive.
          </div>
        )}
      </section>
      {confirmRevoke && (
        <Dialog title="Revoke the deploy token?"
          description="Deploy posts with this token will be refused. Markers already added stay on the chart."
          onClose={() => setConfirmRevoke(false)}>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button variant="outline" onClick={() => setConfirmRevoke(false)}>Keep it</Button>
            <Button variant="danger" onClick={async () => {
              setConfirmRevoke(false);
              try {
                setDeploy(await api(`/api/pulse/websites/${websiteId}/deploy-token`,
                  { method: "DELETE" }));
                setNotice("Deploy token revoked.");
              } catch (err) {
                setError(err instanceof Error ? err.message : "Could not revoke the token");
              }
            }}>Revoke token</Button>
          </div>
        </Dialog>
      )}
      {confirmRemove && (
        <Dialog title="Remove the webhook?"
          description="Forwarding stops. The delivery log stays."
          onClose={() => setConfirmRemove(false)}>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button variant="outline" onClick={() => setConfirmRemove(false)}>Keep it</Button>
            <Button variant="danger" onClick={async () => {
              setConfirmRemove(false);
              try {
                setData(await api(`/api/pulse/websites/${websiteId}/webhooks`, { method: "DELETE" }));
                setForm({ url: "", secret: "", enabled: true, events: "both" });
                setNotice("Webhook removed.");
              } catch (err) {
                setError(err instanceof Error ? err.message : "Could not remove the webhook");
              }
            }}>Remove webhook</Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
