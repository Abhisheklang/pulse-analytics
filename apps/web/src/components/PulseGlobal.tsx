"use client";
import { translate as pulseT, translateOptions as pulseOptions } from "../i18n";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2, Circle, LayoutGrid, Pencil, Plus, RefreshCw, Send, Trash2,
} from "lucide-react";
import { Button, CustomSelect, Dialog, MetricList } from "@pulse/ui";
import { api, formatNumber, Website } from "@/lib/api";
import { BarSeries, StatCells } from "@/components/AnalyticsControls";
import { formatMoney, LoadError } from "@/components/Reports";
import { Toggle } from "@/components/Shares";
import { changeText, fmtDate, Notice, PageHead, PeriodPicker } from "@/components/pulse-shared";

// Roll-up, custom dashboards, getting started and operations. These sit
// above any single website.

type RollupSite = {
  id: string; name: string; domain: string | null;
  pageviews: number; visitors: number; visits: number; bounceRate: number;
  previous: { pageviews: number; visitors: number; visits: number };
};

export function RollupView() {
  const [days, setDays] = useState("30");
  const [data, setData] = useState<{
    totals: {
      pageviews: number; visitors: number; visits: number; bounceRate: number;
      previous: { pageviews: number; visitors: number; visits: number };
    };
    sites: RollupSite[];
    trend: { x: string; pageviews: number; visitors: number }[];
  } | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setData(await api(`/api/pulse/rollup?days=${days}`));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load the roll-up"));
    }
  }, [days]);
  useEffect(() => { load(); }, [load]);
  return (
    <>
      <PageHead title={pulseT("Roll-up")}
        description={pulseT("Every website you can access, added together. Visitors are counted per site, so one person on two sites counts twice.")}
        actions={<PeriodPicker value={days} onChange={setDays} />} />
      <LoadError error={error} onRetry={load} />
      {!data && !error && <div className="card empty"> {pulseT("Adding up your sites")} </div>}
      {data && (
        <>
          <StatCells cells={[
            { label: pulseT("Visitors"), value: formatNumber(data.totals.visitors), hint: pulseT("{0} on the period before", [changeText(data.totals.visitors, data.totals.previous.visitors)]) },
            { label: pulseT("Pageviews"), value: formatNumber(data.totals.pageviews), hint: pulseT("{0} on the period before", [changeText(data.totals.pageviews, data.totals.previous.pageviews)]) },
            { label: pulseT("Visits"), value: formatNumber(data.totals.visits), hint: pulseT("{0} on the period before", [changeText(data.totals.visits, data.totals.previous.visits)]) },
            { label: pulseT("Bounce rate"), value: `${data.totals.bounceRate}%` },
            { label: pulseT("Websites"), value: formatNumber(data.sites.length) },
          ]} />
          <section className="card" aria-label={pulseT("Combined trend")} style={{ marginBottom: 16 }}>
            <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Pageviews by day, all sites")} </h2>
            <BarSeries label={pulseT("Combined daily pageviews")}
              data={data.trend.map((point) => ({ x: point.x, value: point.pageviews }))} />
          </section>
          {data.sites.length ? (
            <div className="grid-3" style={{ marginBottom: 16 }}>
              {data.sites.map((site) => (
                <Link key={site.id} href={`/websites/${site.id}`} className="card site-card">
                  <div className="eyebrow">{site.domain || pulseT("Website")}</div>
                  <h2 style={{ fontSize: 16, margin: "4px 0 10px" }}>{site.name}</h2>
                  <div className="stat-value">{formatNumber(site.visitors)}</div>
                  <p className="muted small" style={{ margin: "4px 0 0" }}>
                     {pulseT("visitors ·")} {changeText(site.visitors, site.previous.visitors)} ·{" "}
                    {formatNumber(site.pageviews)}  {pulseT("pageviews ·")} {site.bounceRate} {pulseT("% bounce")}
</p>
                </Link>
              ))}
            </div>
          ) : (
            <div className="card empty">
               {pulseT("No websites yet.")} <Link href="/websites" style={{ textDecoration: "underline" }}> {pulseT("Add your first website")} </Link>  {pulseT("and it appears here.")}
</div>
          )}
          {data.sites.length > 0 && (
            <section className="card" aria-label={pulseT("Per-site table")}>
              <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Per site")} </h2>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th> {pulseT("Website")} </th><th className="num"> {pulseT("Visitors")} </th><th className="num"> {pulseT("Change")} </th>
                      <th className="num"> {pulseT("Pageviews")} </th><th className="num"> {pulseT("Visits")} </th>
                      <th className="num"> {pulseT("Bounce rate")} </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.sites.map((site) => (
                      <tr key={site.id}>
                        <td><Link href={`/websites/${site.id}`}><strong>{site.name}</strong></Link></td>
                        <td className="num">{formatNumber(site.visitors)}</td>
                        <td className="num">{changeText(site.visitors, site.previous.visitors)}</td>
                        <td className="num">{formatNumber(site.pageviews)}</td>
                        <td className="num">{formatNumber(site.visits)}</td>
                        <td className="num">{site.bounceRate}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </>
  );
}

type DashboardWidget = { id: string; type: string; websiteId: string; title?: string };
type CustomDashboard = {
  id: string; name: string;
  layout: { columns: number; widgets: DashboardWidget[] };
};
type WidgetData = DashboardWidget & {
  websiteName: string | null; error?: string; value?: unknown;
};

const WIDGET_OPTIONS = [
  { value: "visitors", label: "Visitors" },
  { value: "pageviews", label: "Pageviews" },
  { value: "visits", label: "Visits" },
  { value: "bounce", label: "Bounce rate" },
  { value: "trend", label: "Traffic trend" },
  { value: "top-pages", label: "Top pages" },
  { value: "top-referrers", label: "Top referrers" },
  { value: "top-countries", label: "Top countries" },
  { value: "device-split", label: "Device split" },
  { value: "revenue", label: "Revenue" },
  { value: "online", label: "Online now" },
];

function WidgetBody({ widget }: { widget: WidgetData }) {
  if (widget.error) return <div className="empty">{widget.error}</div>;
  const value = widget.value as Record<string, unknown> | unknown[] | null;
  if (Array.isArray(value)) {
    if (widget.type === "trend") {
      return <BarSeries label={pulseT("Traffic trend")}
        data={(value as { x: string; pageviews: number }[])
          .map((point) => ({ x: point.x, value: point.pageviews }))} />;
    }
    return <MetricList rows={(value as { x: string; y: number }[])
      .map((row) => ({ label: row.x, value: row.y }))} />;
  }
  if (value && typeof value === "object") {
    const record = value as { value?: number; prev?: number; currency?: string; transactions?: number };
    const shown = widget.type === "revenue"
      ? formatMoney(record.value || 0, record.currency || "USD")
      : widget.type === "bounce" ? `${record.value || 0}%`
        : formatNumber(record.value || 0);
    return (
      <div>
        <div className="stat-value">{shown}</div>
        <p className="muted small" style={{ margin: "4px 0 0" }}>
          {widget.type === "revenue" && record.transactions !== undefined
            ? pulseT("{0} transactions", [formatNumber(record.transactions)])
            : record.prev !== undefined
              ? pulseT("was {0}", [widget.type === "bounce" ? `${record.prev}%` : formatNumber(record.prev)])
              : pulseT("in the last 5 minutes")}
        </p>
      </div>
    );
  }
  return <div className="empty"> {pulseT("No data")} </div>;
}

export function CustomDashboardsView() {
  const [dashboards, setDashboards] = useState<CustomDashboard[]>([]);
  const [websites, setWebsites] = useState<Website[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [widgets, setWidgets] = useState<WidgetData[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<CustomDashboard | null>(null);
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [widgetForm, setWidgetForm] = useState({ type: "visitors", websiteId: "", title: "" });

  const selected = dashboards.find((dashboard) => dashboard.id === selectedId) || dashboards[0];

  const loadWidgets = useCallback(async (dashboardId: string) => {
    if (!dashboardId) { setWidgets([]); return; }
    try {
      const data = await api<{ widgets: WidgetData[] }>(
        `/api/pulse/dashboards/${dashboardId}/data?days=30`);
      setWidgets(data.widgets);
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load widget data"));
    }
  }, []);

  const load = useCallback(async (keepId?: string) => {
    try {
      const [rows, sites] = await Promise.all([
        api<CustomDashboard[]>("/api/pulse/dashboards"),
        api<Website[]>("/api/websites"),
      ]);
      setDashboards(rows);
      setWebsites(sites);
      const nextId = keepId && rows.some((row) => row.id === keepId)
        ? keepId : rows[0]?.id || "";
      setSelectedId(nextId);
      await loadWidgets(nextId);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load dashboards"));
    }
  }, [loadWidgets]);
  useEffect(() => { load(); }, [load]);

  const create = async () => {
    try {
      const row = await api<CustomDashboard>("/api/pulse/dashboards", {
        method: "POST",
        body: JSON.stringify({ name: newName, layout: { columns: 2, widgets: [] } }),
      });
      setCreating(false); setNewName("");
      setNotice(pulseT("{0} created. Add widgets to fill it.", [row.name]));
      load(row.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not create the dashboard"));
    }
  };

  const saveLayout = async (layout: CustomDashboard["layout"], message: string) => {
    if (!selected) return;
    try {
      await api(`/api/pulse/dashboards/${selected.id}`, {
        method: "PUT", body: JSON.stringify({ layout }),
      });
      setNotice(message);
      load(selected.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not save the layout"));
    }
  };

  const addWidget = async () => {
    if (!selected) return;
    const websiteId = widgetForm.websiteId || websites[0]?.id || "";
    if (!websiteId) { setError(pulseT("Add a website first, then widgets can point at it.")); return; }
    const widget: DashboardWidget = {
      id: `widget-${Date.now()}`,
      type: widgetForm.type, websiteId,
      title: widgetForm.title.trim() || undefined,
    };
    setAdding(false);
    setWidgetForm({ type: "visitors", websiteId: "", title: "" });
    await saveLayout(
      { ...selected.layout, widgets: [...selected.layout.widgets, widget] },
      "Widget added.");
  };

  const remove = async () => {
    if (!confirmDelete) return;
    try {
      await api(`/api/pulse/dashboards/${confirmDelete.id}`, { method: "DELETE" });
      setNotice(pulseT("{0} deleted.", [confirmDelete.name]));
      setConfirmDelete(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not delete the dashboard"));
    }
  };

  return (
    <>
      <PageHead title={pulseT("Custom dashboards")}
        description={pulseT("Named sets of widgets over your sites, in one, two or three columns. Values are computed live for the last 30 days.")}
        actions={(
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus size={15} />  {pulseT("New dashboard")}
</Button>
        )} />
      <LoadError error={error} onRetry={() => load(selected?.id)} />
      <Notice text={notice} />
      {dashboards.length ? (
        <>
          <div className="toolbar">
            <div className="field">
              <span className="field-label"> {pulseT("Dashboard")} </span>
              <CustomSelect label={pulseT("Dashboard")} value={selected?.id || ""}
                options={dashboards.map((dashboard) => ({
                  value: dashboard.id, label: dashboard.name,
                }))}
                onChange={(id) => { setSelectedId(id); loadWidgets(id); }} />
            </div>
            {selected && (
              <div className="field">
                <span className="field-label"> {pulseT("Columns")} </span>
                <CustomSelect label={pulseT("Columns")} value={String(selected.layout.columns)}
                  options={[
                    { value: "1", label: pulseT("1 column") },
                    { value: "2", label: pulseT("2 columns") },
                    { value: "3", label: pulseT("3 columns") },
                  ]}
                  onChange={(columns) => saveLayout(
                    { ...selected.layout, columns: Number(columns) }, "Layout saved.")}
                  minWidth={140} />
              </div>
            )}
            <span style={{ flex: 1 }} />
            <Button variant="outline" onClick={() => setAdding(true)}>
              <Plus size={15} />  {pulseT("Add widget")}
</Button>
            {selected && (
              <Button variant="quiet" aria-label={`Rename ${selected.name}`}
                onClick={() => { setRenameValue(selected.name); setRenaming(true); }}>
                <Pencil size={15} />
              </Button>
            )}
            {selected && (
              <Button variant="quiet" aria-label={`Delete ${selected.name}`}
                onClick={() => setConfirmDelete(selected)}>
                <Trash2 size={15} />
              </Button>
            )}
          </div>
          {widgets.length ? (
            <div style={{
              display: "grid", gap: 16,
              gridTemplateColumns: `repeat(${selected?.layout.columns || 2}, minmax(0, 1fr))`,
            }} className="custom-dashboard-grid">
              {widgets.map((widget) => (
                <section className="card widget-card" key={widget.id}
                  aria-label={widget.title || widget.type}>
                  <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="eyebrow">{widget.websiteName || pulseT("Website")}</div>
                      <h2 style={{ fontSize: 16, margin: "4px 0 12px" }}>
                        {widget.title || WIDGET_OPTIONS.find((o) => o.value === widget.type)?.label || widget.type}
                      </h2>
                    </div>
                    <Button variant="quiet" size="sm" aria-label={pulseT("Remove widget")}
                      onClick={() => selected && saveLayout({
                        ...selected.layout,
                        widgets: selected.layout.widgets.filter((w) => w.id !== widget.id),
                      }, "Widget removed.")}>
                      <Trash2 size={14} />
                    </Button>
                  </div>
                  <WidgetBody widget={widget} />
                </section>
              ))}
            </div>
          ) : (
            <div className="card empty">
              <LayoutGrid size={22} style={{ display: "block", margin: "0 auto 8px" }} />
               {pulseT("This dashboard has no widgets yet. Add one above.")}
</div>
          )}
          <style>{`@media (max-width: 820px){.custom-dashboard-grid{grid-template-columns:1fr!important}}`}</style>
        </>
      ) : (
        <div className="card empty">
          <LayoutGrid size={22} style={{ display: "block", margin: "0 auto 8px" }} />
           {pulseT("No custom dashboards yet. Create one and add widgets from any of your sites.")}
</div>
      )}

      {creating && (
        <Dialog title={pulseT("New dashboard")} onClose={() => setCreating(false)}>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="dashboard-name"> {pulseT("Name")} </label>
            <input id="dashboard-name" className="input" value={newName}
              placeholder={pulseT("Store at a glance")}
              onChange={(e) => setNewName(e.target.value)} />
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button variant="outline" onClick={() => setCreating(false)}> {pulseT("Cancel")} </Button>
            <Button variant="primary" disabled={!newName.trim()} onClick={create}>
               {pulseT("Create dashboard")}
</Button>
          </div>
        </Dialog>
      )}
      {adding && (
        <Dialog title={pulseT("Add widget")} onClose={() => setAdding(false)}>
          <div className="field" style={{ marginBottom: 12 }}>
            <span className="field-label"> {pulseT("Widget")} </span>
            <CustomSelect label={pulseT("Widget type")} value={widgetForm.type} options={pulseOptions(WIDGET_OPTIONS)}
              onChange={(type) => setWidgetForm({ ...widgetForm, type })} />
          </div>
          <div className="field" style={{ marginBottom: 12 }}>
            <span className="field-label"> {pulseT("Website")} </span>
            <CustomSelect label={pulseT("Website")} value={widgetForm.websiteId || websites[0]?.id || ""}
              options={websites.map((site) => ({ value: site.id, label: site.name }))}
              onChange={(websiteId) => setWidgetForm({ ...widgetForm, websiteId })} />
          </div>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="widget-title"> {pulseT("Title (optional)")} </label>
            <input id="widget-title" className="input" value={widgetForm.title}
              onChange={(e) => setWidgetForm({ ...widgetForm, title: e.target.value })} />
          </div>
          {!websites.length && (
            <p className="muted small"> {pulseT("Add a website first, then widgets can point at it.")} </p>
          )}
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button variant="outline" onClick={() => setAdding(false)}> {pulseT("Cancel")} </Button>
            <Button variant="primary" disabled={!websites.length} onClick={addWidget}
              title={!websites.length ? "Add a website first, then widgets can point at it" : undefined}>
               {pulseT("Add widget")}
</Button>
          </div>
        </Dialog>
      )}
      {renaming && selected && (
        <Dialog title={pulseT("Rename dashboard")} onClose={() => setRenaming(false)}>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="dashboard-rename"> {pulseT("Name")} </label>
            <input id="dashboard-rename" className="input" value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)} />
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button variant="outline" onClick={() => setRenaming(false)}> {pulseT("Cancel")} </Button>
            <Button variant="primary" disabled={!renameValue.trim()} onClick={async () => {
              try {
                await api(`/api/pulse/dashboards/${selected.id}`, {
                  method: "PUT", body: JSON.stringify({ name: renameValue }),
                });
                setRenaming(false);
                setNotice(pulseT("Dashboard renamed."));
                load(selected.id);
              } catch (err) {
                setError(err instanceof Error ? err.message : pulseT("Could not rename the dashboard"));
              }
            }}> {pulseT("Save name")} </Button>
          </div>
        </Dialog>
      )}
      {confirmDelete && (
        <Dialog title={`Delete ${confirmDelete.name}?`}
          description={pulseT("The dashboard and its widget layout are removed. Website data is untouched.")}
          onClose={() => setConfirmDelete(null)}>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button variant="outline" onClick={() => setConfirmDelete(null)}> {pulseT("Keep it")} </Button>
            <Button variant="danger" onClick={remove}> {pulseT("Delete dashboard")} </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

type Onboarding = {
  dismissed: boolean; complete: boolean; websiteCount: number; hasTraffic: boolean;
  steps: { key: string; label: string; done: boolean; hint: string; href?: string; manual?: boolean }[];
};

export function GettingStartedView() {
  const [data, setData] = useState<Onboarding | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const load = useCallback(async () => {
    try {
      setData(await api("/api/pulse/onboarding"));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load the checklist"));
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  const update = async (payload: Record<string, boolean>, message: string) => {
    try {
      setData(await api("/api/pulse/onboarding", {
        method: "PUT", body: JSON.stringify(payload),
      }));
      setNotice(message);
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not update the checklist"));
    }
  };
  return (
    <>
      <PageHead title={pulseT("Getting started")}
        description={pulseT("The short path from a fresh install to real numbers. Steps tick themselves off as Pulse detects them.")} />
      <LoadError error={error} onRetry={load} />
      <Notice text={notice} />
      {!data && !error && <div className="card empty"> {pulseT("Checking your setup")} </div>}
      {data && (
        <section className="card" aria-label={pulseT("Setup checklist")}>
          {data.complete && (
            <p style={{ marginTop: 0 }}>
              <strong> {pulseT("Setup complete.")} </strong>{" "}
              <span className="muted"> {pulseT("Traffic is arriving and the basics are in place.")} </span>
            </p>
          )}
          <ul className="timeline">
            {data.steps.map((step) => (
              <li key={step.key}>
                {step.done
                  ? <CheckCircle2 size={20} style={{ color: "var(--success-text)", flex: "none" }} />
                  : <Circle size={20} style={{ color: "var(--muted)", flex: "none" }} />}
                <span style={{ flex: 1, minWidth: 0 }}>
                  <strong>{pulseT(step.label)}</strong>
                  <div className="muted small">{pulseT(step.hint)}</div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
                    {step.href && !step.done && (
                      <Link href={step.href} className="btn outline sm"> {pulseT("Open")} </Link>
                    )}
                    {step.manual && !step.done && (
                      <Button variant="outline" size="sm"
                        onClick={() => update({ snippetConfirmed: true }, "Snippet marked as installed.")}>
                         {pulseT("Mark done")}
</Button>
                    )}
                  </div>
                </span>
              </li>
            ))}
          </ul>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 16 }}>
            <Button variant="outline" onClick={load}><RefreshCw size={15} />  {pulseT("Check again")} </Button>
            {data.dismissed ? (
              <Button variant="quiet"
                onClick={() => update({ dismissed: false }, "Checklist shown again.")}>
                 {pulseT("Show the getting started banner again")}
</Button>
            ) : (
              <Button variant="quiet"
                onClick={() => update({ dismissed: true }, "Banner hidden. This page stays here when you need it.")}>
                 {pulseT("Hide the getting started banner")}
</Button>
            )}
          </div>
        </section>
      )}
    </>
  );
}

type SchedulerData = {
  config: {
    enabled: boolean; alertsIntervalMinutes: number; reportsIntervalMinutes: number;
    uptimeIntervalMinutes: number; retentionIntervalMinutes: number;
  };
  jobs: {
    job: string; intervalMinutes: number; lastRunAt: string | null;
    nextDueAt: string | null; lastResult: string | null; running: boolean;
  }[];
  logs: { id: string; job: string; ok: boolean; items: number; detail: string; createdAt: string }[];
};
type MailData = {
  smtpHost: string | null; smtpPort: number; smtpSecure: boolean;
  smtpUser: string | null; smtpPassword: string | null; hasPassword: boolean;
  fromName: string | null; fromEmail: string | null; configured: boolean;
};
type AuditRow = {
  id: string; username: string; action: string; websiteName: string | null;
  details: Record<string, unknown>; createdAt: string;
};

const JOB_LABELS: Record<string, string> = {
  alerts: "Alert checks", reports: "Scheduled digests",
  uptime: "Uptime probes", retention: "Retention cleanup",
};

export function OperationsView({ section = "all" }: { section?: "all" | "scheduler" | "settings" | "audit" } = {}) {
  const [scheduler, setScheduler] = useState<SchedulerData | null>(null);
  const [mail, setMail] = useState<MailData | null>(null);
  const [auditRows, setAuditRows] = useState<AuditRow[]>([]);
  const [auditFilter, setAuditFilter] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [mailForm, setMailForm] = useState({
    smtpHost: "", smtpPort: "587", smtpSecure: false, smtpUser: "",
    smtpPassword: "", fromName: "", fromEmail: "",
  });
  const [testTo, setTestTo] = useState("");

  const load = useCallback(async () => {
    try {
      const [schedulerData, mailData, rows] = await Promise.all([
        api<SchedulerData>("/api/pulse/scheduler"),
        api<MailData>("/api/pulse/settings"),
        api<AuditRow[]>("/api/pulse/audit?limit=60"),
      ]);
      setScheduler(schedulerData);
      setMail(mailData);
      setAuditRows(rows);
      setMailForm({
        smtpHost: mailData.smtpHost || "", smtpPort: String(mailData.smtpPort),
        smtpSecure: mailData.smtpSecure, smtpUser: mailData.smtpUser || "",
        smtpPassword: mailData.smtpPassword || "",
        fromName: mailData.fromName || "", fromEmail: mailData.fromEmail || "",
      });
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load operations"));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const saveScheduler = async (payload: Record<string, unknown>, message: string) => {
    try {
      setScheduler(await api("/api/pulse/scheduler", {
        method: "PUT", body: JSON.stringify(payload),
      }));
      setNotice(message);
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not save scheduler settings"));
    }
  };

  const runJob = async (job: string) => {
    setBusy(job);
    try {
      const result = await api<{ result: { detail: string }; state: SchedulerData }>(
        "/api/pulse/scheduler", { method: "POST", body: JSON.stringify({ job }) });
      setScheduler(result.state);
      setNotice(`${JOB_LABELS[job] || job}: ${result.result.detail}.`);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not run the job"));
    } finally { setBusy(""); }
  };

  const saveMail = async () => {
    setBusy("mail");
    try {
      const result = await api<MailData>("/api/pulse/settings", {
        method: "PUT",
        body: JSON.stringify({
          smtpHost: mailForm.smtpHost || null,
          smtpPort: Number(mailForm.smtpPort) || 587,
          smtpSecure: mailForm.smtpSecure,
          smtpUser: mailForm.smtpUser || null,
          smtpPassword: mailForm.smtpPassword || null,
          fromName: mailForm.fromName || null,
          fromEmail: mailForm.fromEmail || null,
        }),
      });
      setMail(result);
      setNotice(pulseT("Mail settings saved. Send a test to check them."));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not save mail settings"));
    } finally { setBusy(""); }
  };

  const sendTest = async () => {
    setBusy("test");
    try {
      await api("/api/pulse/settings/test-email", {
        method: "POST", body: JSON.stringify({ to: testTo }),
      });
      setNotice(pulseT("Test email sent to {0}.", [testTo]));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Test email failed"));
    } finally { setBusy(""); }
  };

  const filterAudit = async (value: string) => {
    setAuditFilter(value);
    try {
      setAuditRows(await api(`/api/pulse/audit?limit=60${value ? `&action=${encodeURIComponent(value)}` : ""}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not filter the audit log"));
    }
  };

  if (error && !scheduler && !mail) {
    return (
      <>
        <PageHead title={section === "scheduler" ? "Scheduler" : section === "settings" ? "Settings" : section === "audit" ? "Audit log" : "Operations"}
          description={pulseT("This area is for admins.")} />
        <LoadError error={error} onRetry={load} />
      </>
    );
  }

  return (
    <>
      <PageHead title={section === "scheduler" ? "Scheduler" : section === "settings" ? "Settings" : section === "audit" ? "Audit log" : "Operations"}
        description={section === "scheduler"
          ? "Background jobs for alerts, digests, uptime probes and retention cleanup."
          : section === "settings"
            ? "Outgoing mail settings for email alerts, digests and test messages."
            : section === "audit"
              ? "Who did what: sensitive actions across this install."
              : "The background scheduler, outgoing mail settings and the audit log of sensitive actions."} />
      <LoadError error={error} onRetry={load} />
      <Notice text={notice} />
      {(section === "all" || section === "scheduler") && (
      <section className="card" aria-label={pulseT("Scheduler")} style={{ marginBottom: 16 }}>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
          <div style={{ flex: 1, minWidth: 240 }}>
            <h2 style={{ fontSize: 16, margin: "0 0 4px" }}> {pulseT("Scheduler")} </h2>
            <p className="muted small" style={{ margin: 0 }}>
               {pulseT("Runs inside this server. A database lease stops two instances running the same job at once. Cron endpoints can trigger the same jobs from outside.")}
</p>
          </div>
          {scheduler && (
            <Toggle checked={scheduler.config.enabled}
              label={scheduler.config.enabled ? "Scheduler on" : "Scheduler off"}
              onChange={(enabled) => saveScheduler({ enabled },
                enabled ? "Scheduler is on." : "Scheduler is off. Jobs can still be run by hand.")} />
          )}
        </div>
        {scheduler ? (
          <div className="table-wrap" style={{ marginTop: 14 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th> {pulseT("Job")} </th><th> {pulseT("Every")} </th><th> {pulseT("Last run")} </th><th> {pulseT("Next due")} </th>
                  <th> {pulseT("Last result")} </th><th />
                </tr>
              </thead>
              <tbody>
                {scheduler.jobs.map((job) => (
                  <tr key={job.job}>
                    <td><strong>{JOB_LABELS[job.job] || job.job}</strong>
                      {job.running && <div className="muted small"> {pulseT("Running now")} </div>}</td>
                    <td>
                      <CustomSelect label={`Interval for ${job.job}`}
                        value={String(job.intervalMinutes)} minWidth={130}
                        options={[1, 5, 15, 30, 60, 360, 1440].map((minutes) => ({
                          value: String(minutes),
                          label: minutes < 60 ? `${minutes} min`
                            : minutes === 60 ? "1 hour"
                              : minutes === 1440 ? "1 day" : `${minutes / 60} hours`,
                        }))}
                        onChange={(value) => saveScheduler(
                          { [`${job.job}IntervalMinutes`]: Number(value) },
                          `${JOB_LABELS[job.job]} now run every ${value} minutes.`)} />
                    </td>
                    <td>{fmtDate(job.lastRunAt)}</td>
                    <td>{fmtDate(job.nextDueAt)}</td>
                    <td>{job.lastResult || pulseT("Not run yet")}</td>
                    <td>
                      <Button variant="outline" size="sm" disabled={busy === job.job}
                        onClick={() => runJob(job.job)}>
                        <RefreshCw size={14} />  {pulseT("Run now")}
</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="empty"> {pulseT("Loading scheduler")} </div>}
        {scheduler && scheduler.logs.length > 0 && (
          <>
            <h3 style={{ fontSize: 14, margin: "18px 0 8px" }}> {pulseT("Recent runs")} </h3>
            <ul className="timeline">
              {scheduler.logs.slice(0, 8).map((log) => (
                <li key={log.id}>
                  <span className={`timeline-dot ${log.ok ? "event" : ""}`} aria-hidden />
                  <span>
                    <strong>{JOB_LABELS[log.job] || log.job}</strong> · {fmtDate(log.createdAt)}
                    <div className="muted small">{log.detail}</div>
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      )}

      <div className={section === "all" ? "grid-2" : ""} style={{ marginBottom: 16 }}>
        {(section === "all" || section === "settings") && (
        <section className="card" aria-label={pulseT("Mail settings")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Outgoing mail")} </h2>
          <p className="muted small">
             {pulseT("Used for email alerts, digests and test messages.")}
{mail?.configured ? pulseT(" Currently configured.") : pulseT(" Not configured yet, so email delivery will fail honestly in the logs.")}
          </p>
          <div className="grid-2" style={{ marginBottom: 12 }}>
            <div className="field">
              <label htmlFor="smtp-host"> {pulseT("Mail server")} </label>
              <input id="smtp-host" className="input" value={mailForm.smtpHost}
                placeholder={pulseT("smtp.example.com")}
                onChange={(e) => setMailForm({ ...mailForm, smtpHost: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="smtp-port"> {pulseT("Port")} </label>
              <input id="smtp-port" className="input" inputMode="numeric" value={mailForm.smtpPort}
                onChange={(e) => setMailForm({ ...mailForm, smtpPort: e.target.value })} />
            </div>
          </div>
          <div className="grid-2" style={{ marginBottom: 12 }}>
            <div className="field">
              <label htmlFor="smtp-user"> {pulseT("Username")} </label>
              <input id="smtp-user" className="input" value={mailForm.smtpUser} autoComplete="off"
                onChange={(e) => setMailForm({ ...mailForm, smtpUser: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="smtp-password"> {pulseT("Password")} </label>
              <input id="smtp-password" className="input" type="password" autoComplete="off"
                value={mailForm.smtpPassword}
                placeholder={mail?.hasPassword ? pulseT("Saved, leave as is to keep it") : ""}
                onChange={(e) => setMailForm({ ...mailForm, smtpPassword: e.target.value })} />
            </div>
          </div>
          <div className="grid-2" style={{ marginBottom: 12 }}>
            <div className="field">
              <label htmlFor="from-name"> {pulseT("From name")} </label>
              <input id="from-name" className="input" value={mailForm.fromName}
                placeholder={pulseT("Pulse")}
                onChange={(e) => setMailForm({ ...mailForm, fromName: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="from-email"> {pulseT("From address")} </label>
              <input id="from-email" className="input" value={mailForm.fromEmail}
                placeholder={pulseT("pulse@example.com")}
                onChange={(e) => setMailForm({ ...mailForm, fromEmail: e.target.value })} />
            </div>
          </div>
          <Toggle checked={mailForm.smtpSecure}
            label={mailForm.smtpSecure ? "Implicit TLS on" : "Implicit TLS off, STARTTLS when offered"}
            onChange={(smtpSecure) => setMailForm({ ...mailForm, smtpSecure })} />
          <div style={{ marginTop: 14 }}>
            <Button variant="primary" disabled={busy === "mail"} onClick={saveMail}>
               {pulseT("Save mail settings")}
</Button>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end", marginTop: 18 }}>
            <div className="field" style={{ flex: 1, minWidth: 180 }}>
              <label htmlFor="test-email-to"> {pulseT("Send a test to")} </label>
              <input id="test-email-to" className="input" value={testTo}
                placeholder={pulseT("you@example.com")}
                onChange={(e) => setTestTo(e.target.value)} />
            </div>
            <Button variant="outline" disabled={busy === "test" || !testTo.trim()} onClick={sendTest}>
              <Send size={15} />  {pulseT("Send test")}
</Button>
          </div>
        </section>
        )}
        {(section === "all" || section === "audit") && (
        <section className="card" aria-label={pulseT("Audit log")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Audit log")} </h2>
          <div className="field" style={{ marginBottom: 12 }}>
            <span className="field-label"> {pulseT("Filter by action")} </span>
            <CustomSelect label={pulseT("Filter by action")} value={auditFilter || "all"} minWidth={230}
              options={[
                { value: "all", label: pulseT("All actions") },
                { value: "user.", label: pulseT("User changes") },
                { value: "two-factor.", label: pulseT("Two-factor") },
                { value: "api-key.", label: pulseT("API keys") },
                { value: "data.export", label: pulseT("Data exports") },
                { value: "privacy.", label: pulseT("Privacy and retention") },
                { value: "alert", label: pulseT("Alerts") },
                { value: "scheduler", label: pulseT("Scheduler") },
                { value: "settings.", label: pulseT("Settings") },
              ]}
              onChange={(value) => filterAudit(value === "all" ? "" : value)} />
          </div>
          {auditRows.length ? (
            <ul className="timeline">
              {auditRows.slice(0, 20).map((row) => (
                <li key={row.id}>
                  <span className="timeline-dot" aria-hidden />
                  <span style={{ minWidth: 0 }}>
                    <strong>{row.action}</strong> · {row.username} · {fmtDate(row.createdAt)}
                    <div className="muted small" style={{ overflowWrap: "anywhere" }}>
                      {row.websiteName ? `${row.websiteName} · ` : ""}
                      {Object.entries(row.details || {})
                        .map(([key, value]) => `${key}: ${String(value)}`).join(", ")}
                    </div>
                  </span>
                </li>
              ))}
            </ul>
          ) : <div className="empty"> {pulseT("No audit entries match.")} </div>}
        </section>
        )}
      </div>
    </>
  );
}
