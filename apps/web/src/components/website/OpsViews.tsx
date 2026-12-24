"use client";
import { translate as pulseT, getStoredLocale, translateServerMessage } from "../../i18n";
import { formatDateTime } from "@/i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import { Download, FileUp, Play, Plus, Search, ShieldCheck, Trash2 } from "lucide-react";
import { Button, CustomSelect, Dialog } from "@pulse/ui";
import { api, formatNumber } from "@/lib/api";
import { StatCells } from "@/components/AnalyticsControls";
import { LoadError } from "@/components/Reports";
import { Toggle } from "@/components/Shares";

function PageHead({ title, description }: { title: string; description: string }) {
  return (
    <div className="page-header">
      <div><h1>{title}</h1><p>{description}</p></div>
    </div>
  );
}

type PrivacyData = {
  retentionDays: number; retentionAutoDelete: boolean;
  cutoffAt: string | null; wouldDeleteEvents: number;
  nextAutoCleanupAt: string | null; lastCleanupAt: string | null;
  revenueCurrency: string;
  counts: { events: number; sessions: number; replayChunks: number; heatmapEvents: number; errorEvents: number };
  oldestEventAt: string | null;
};
type AuditRow = { id: string; username: string; action: string; details: Record<string, unknown>; createdAt: string };
type VisitorResult = {
  sessions: { id: string; distinctId: string | null; browser: string | null; device: string | null; country: string | null; city: string | null }[];
  events: number; replayChunks: number; errorEvents: number;
  properties: { key: string; value: unknown }[];
};

const RETENTION_OPTIONS = [
  { value: "0", label: "Keep everything" },
  { value: "30", label: "Delete after 30 days" },
  { value: "90", label: "Delete after 90 days" },
  { value: "180", label: "Delete after 180 days" },
  { value: "365", label: "Delete after 1 year" },
  { value: "730", label: "Delete after 2 years" },
];

export function PrivacyView({ websiteId }: { websiteId: string }) {
  const [data, setData] = useState<PrivacyData | null>(null);
  const [auditRows, setAuditRows] = useState<AuditRow[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [visitorId, setVisitorId] = useState("");
  const [visitor, setVisitor] = useState<VisitorResult | null>(null);
  const [confirmErase, setConfirmErase] = useState(false);
  const [confirmCleanup, setConfirmCleanup] = useState(false);
  const [exportRange, setExportRange] = useState("30");

  const load = useCallback(async () => {
    try {
      const [settings, rows] = await Promise.all([
        api<PrivacyData>(`/api/pulse/websites/${websiteId}/privacy`),
        api<AuditRow[]>(`/api/pulse/websites/${websiteId}/privacy/audit`),
      ]);
      setData(settings); setAuditRows(rows); setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load privacy settings"));
    }
  }, [websiteId]);

  useEffect(() => { load(); }, [load]);

  const saveRetention = async (value: string, autoDelete?: boolean) => {
    const nextAuto = autoDelete ?? data?.retentionAutoDelete ?? true;
    try {
      const settings = await api<PrivacyData>(`/api/pulse/websites/${websiteId}/privacy`, {
        method: "PUT",
        body: JSON.stringify({
          retentionDays: Number(value), retentionAutoDelete: nextAuto,
        }),
      });
      setData(settings);
      setNotice(Number(value)
        ? nextAuto
          ? `Retention saved. Raw data older than ${value} days is deleted automatically on the scheduler.`
          : `Retention saved. Automatic deletion is off, so cleanup only runs when you ask.`
        : pulseT("Retention saved. Nothing will be deleted by cleanup."));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not save retention"));
    }
  };

  const runCleanup = async () => {
    setBusy(true); setConfirmCleanup(false);
    try {
      const result = await api<{ deleted: Record<string, number> }>(
        `/api/pulse/websites/${websiteId}/privacy/cleanup`, { method: "POST" });
      const total = Object.values(result.deleted).reduce((a, b) => a + b, 0);
      setNotice(total
        ? pulseT("Cleanup done. Removed {0} old records.", [formatNumber(total)])
        : pulseT("Cleanup done. Nothing was old enough to remove."));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Cleanup failed"));
    } finally { setBusy(false); }
  };

  const download = async (format: string) => {
    setBusy(true);
    try {
      const end = Date.now();
      const start = end - Number(exportRange) * 86400000;
      const res = await fetch(
        `/api/websites/${websiteId}/export?format=${format}&startAt=${start}&endAt=${end}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(translateServerMessage(body?.error?.message || "Export failed"));
      }
      const blob = await res.blob();
      const disposition = res.headers.get("content-disposition") || "";
      const name = disposition.match(/filename="([^"]+)"/)?.[1] || `pulse-export.${format}`;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url; link.download = name; link.click();
      URL.revokeObjectURL(url);
      const truncated = res.headers.get("x-pulse-export-truncated") === "true";
      const rowsExported = res.headers.get("x-pulse-export-rows");
      const total = res.headers.get("x-pulse-export-total");
      setNotice(truncated
        ? pulseT("Export downloaded as {0}. It is truncated: {1} of {2} events in range. Export a shorter date range for the rest.", [name, rowsExported, total])
        : pulseT("Export downloaded as {0}.", [name]));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Export failed"));
    } finally { setBusy(false); }
  };

  const lookup = async () => {
    setVisitor(null);
    try {
      const isUuid = /^[0-9a-f-]{36}$/i.test(visitorId.trim());
      const result = await api<VisitorResult>(
        `/api/pulse/websites/${websiteId}/privacy/visitor`, {
          method: "POST",
          body: JSON.stringify(isUuid
            ? { sessionId: visitorId.trim() } : { distinctId: visitorId.trim() }),
        });
      setVisitor(result); setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Visitor lookup failed"));
    }
  };

  const erase = async () => {
    setConfirmErase(false); setBusy(true);
    try {
      const isUuid = /^[0-9a-f-]{36}$/i.test(visitorId.trim());
      const result = await api<{ deleted: Record<string, number> }>(
        `/api/pulse/websites/${websiteId}/privacy/visitor/erase`, {
          method: "POST",
          body: JSON.stringify(isUuid
            ? { sessionId: visitorId.trim() } : { distinctId: visitorId.trim() }),
        });
      setNotice(pulseT("Visitor erased. Removed {0} events and {1} sessions.", [formatNumber(result.deleted.events), formatNumber(result.deleted.sessions)]));
      setVisitor(null); setVisitorId("");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Erasure failed"));
    } finally { setBusy(false); }
  };

  return (
    <>
      <PageHead title={pulseT("Privacy and retention")}
        description={pulseT("What is stored for this website, how long it is kept, and how to take it out or erase one visitor.")} />
      <LoadError error={error} onRetry={load} />
      {notice && <p className="small" role="status">{notice}</p>}
      {!data && !error && <div className="card empty"> {pulseT("Loading privacy settings")} </div>}
      {data && (
        <>
          <StatCells cells={[
            { label: pulseT("Events stored"), value: formatNumber(data.counts.events) },
            { label: pulseT("Visitors stored"), value: formatNumber(data.counts.sessions) },
            { label: pulseT("Replay chunks"), value: formatNumber(data.counts.replayChunks) },
            { label: pulseT("Error events"), value: formatNumber(data.counts.errorEvents) },
          ]} />
          <div className="grid-2" style={{ marginBottom: 16 }}>
            <section className="card" aria-label={pulseT("Retention")}>
              <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Retention")} </h2>
              <p className="muted small">
                 {pulseT("Oldest event:")} {data.oldestEventAt
                  ? new Date(data.oldestEventAt).toLocaleDateString(getStoredLocale()) : pulseT("none yet")}.
                {data.retentionDays
                  ? pulseT(" Raw events, replays, heatmap points and error events older than {0} days are removed, in small batches.", [data.retentionDays])
                  : pulseT(" Choose a period and old raw data is removed on the scheduler, or only when you ask.")}
              </p>
              <div className="field" style={{ marginBottom: 12 }}>
                <span className="field-label"> {pulseT("Keep raw data")} </span>
                <CustomSelect label={pulseT("Retention period")} value={String(data.retentionDays)}
                  options={RETENTION_OPTIONS.some((o) => o.value === String(data.retentionDays))
                    ? RETENTION_OPTIONS
                    : [...RETENTION_OPTIONS, { value: String(data.retentionDays), label: pulseT("Delete after {0} days", [data.retentionDays]) }]}
                  onChange={(value) => saveRetention(value)} />
              </div>
              <Toggle checked={data.retentionAutoDelete}
                label={data.retentionAutoDelete ? "Automatic deletion on" : "Automatic deletion off"}
                onChange={(enabled) => saveRetention(String(data.retentionDays), enabled)} />
              <p className="muted small">
                {data.retentionDays
                  ? pulseT("{0} events are already older than the cutoff{1}.", [formatNumber(data.wouldDeleteEvents), data.cutoffAt ? ` (${new Date(data.cutoffAt).toLocaleDateString(getStoredLocale())})` : ""])
                  : pulseT("No cutoff is set.")}
                {data.nextAutoCleanupAt
                  ? pulseT(" Next automatic cleanup is due {0}.", [formatDateTime(data.nextAutoCleanupAt)])
                  : ""}
                {data.lastCleanupAt
                  ? pulseT(" Last cleanup {0}.", [formatDateTime(data.lastCleanupAt)])
                  : pulseT(" No cleanup has run yet.")}
              </p>
              <Button variant="outline" disabled={busy || !data.retentionDays}
                onClick={() => setConfirmCleanup(true)}>
                <Trash2 size={15} />  {pulseT("Run cleanup now")}
</Button>
              {!data.retentionDays && (
                <p className="muted small"> {pulseT("Choose a retention period to enable cleanup.")} </p>
              )}
            </section>
            <section className="card" aria-label={pulseT("Export data")}>
              <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Export events")} </h2>
              <p className="muted small">
                 {pulseT("A file of pageviews and events for this website. Only people who can edit this website can export, and every export is written to the audit log.")}
</p>
              <div className="field" style={{ marginBottom: 12 }}>
                <span className="field-label"> {pulseT("Range")} </span>
                <CustomSelect label={pulseT("Export range")} value={exportRange}
                  options={[
                    { value: "7", label: pulseT("Last 7 days") },
                    { value: "30", label: pulseT("Last 30 days") },
                    { value: "90", label: pulseT("Last 90 days") },
                    { value: "365", label: pulseT("Last year") },
                  ]} onChange={setExportRange} />
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Button variant="primary" disabled={busy} onClick={() => download("csv")}>
                  <Download size={15} />  {pulseT("Download CSV")}
</Button>
                <Button variant="outline" disabled={busy} onClick={() => download("json")}>
                  <Download size={15} />  {pulseT("Download JSON")}
</Button>
              </div>
            </section>
          </div>

          <div className="grid-2" style={{ marginBottom: 16 }}>
            <section className="card" aria-label={pulseT("Stored fields")}>
              <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("What is stored")} </h2>
              <div className="table-wrap">
                <table className="data-table" style={{ minWidth: 0 }}>
                  <thead><tr><th> {pulseT("Field")} </th><th> {pulseT("Stored")} </th></tr></thead>
                  <tbody>
                    {[
                      ["Page path and title", "Yes"],
                      ["Referrer and campaign tags", "Yes"],
                      ["Browser, system, device, screen", "Yes"],
                      ["Country, region, city", "When the host provides it"],
                      ["IP address", "No"],
                      ["Cookies on the tracked site", "No"],
                      ["Field values in replays", "No, always masked"],
                      ["Form field names and values", "No, count only"],
                      ["Outbound link query strings", "No, dropped"],
                      ["Distinct ID from identify", "Only when the site sends it"],
                    ].map(([field, stored]) => (
                      <tr key={field}><td>{field}</td><td>{stored}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            <section className="card" aria-label={pulseT("Visitor lookup")}>
              <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("One visitor")} </h2>
              <p className="muted small">
                 {pulseT("Look up a distinct ID or session ID to see what is stored, then erase it if the person asks.")}
</p>
              <div className="field" style={{ marginBottom: 12 }}>
                <label htmlFor="visitor-id"> {pulseT("Distinct ID or session ID")} </label>
                <input id="visitor-id" className="input" value={visitorId}
                  placeholder={pulseT("user-123")}
                  onChange={(e) => setVisitorId(e.target.value)} />
              </div>
              <Button variant="outline" disabled={!visitorId.trim()} onClick={lookup}>
                <Search size={15} />  {pulseT("Look up")}
</Button>
              {visitor && (
                <div style={{ marginTop: 14 }}>
                  <p className="small" style={{ marginTop: 0 }}>
                    {formatNumber(visitor.sessions.length)}  {pulseT("sessions,")} {" "}
                    {formatNumber(visitor.events)}  {pulseT("events,")} {" "}
                    {formatNumber(visitor.replayChunks)}  {pulseT("replay chunks,")} {" "}
                    {formatNumber(visitor.errorEvents)}  {pulseT("error events.")}
</p>
                  {visitor.properties.length > 0 && (
                    <p className="small muted">
                       {pulseT("Properties:")} {visitor.properties.map((p) => `${p.key} = ${String(p.value)}`).join(", ")}
                    </p>
                  )}
                  <Button variant="danger" size="sm" disabled={busy}
                    onClick={() => setConfirmErase(true)}>
                    <Trash2 size={15} />  {pulseT("Erase this visitor")}
</Button>
                </div>
              )}
            </section>
          </div>

          <section className="card" aria-label={pulseT("Audit log")}>
            <h2 style={{ fontSize: 16, marginTop: 0 }}>
              <ShieldCheck size={16} style={{ verticalAlign: -2 }} />  {pulseT("Audit log")}
</h2>
            {auditRows.length === 0 ? (
              <div className="empty"> {pulseT("Exports, imports, cleanup and erasure will be recorded here.")} </div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr><th> {pulseT("When")} </th><th> {pulseT("Who")} </th><th> {pulseT("Action")} </th><th> {pulseT("Details")} </th></tr></thead>
                  <tbody>
                    {auditRows.map((row) => (
                      <tr key={row.id}>
                        <td style={{ whiteSpace: "nowrap" }}>
                          {formatDateTime(row.createdAt, {
                            month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
                          })}
                        </td>
                        <td>{row.username}</td>
                        <td>{row.action}</td>
                        <td className="small muted" style={{ overflowWrap: "anywhere" }}>
                          {Object.entries(row.details || {})
                            .map(([k, v]) => `${k}: ${String(v)}`).join(", ") || pulseT("None")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
      {confirmCleanup && (
        <Dialog title={pulseT("Run retention cleanup?")}
          description={`Events, replays, heatmap points and error events older than ${data?.retentionDays} days will be deleted. This cannot be undone.`}
          onClose={() => setConfirmCleanup(false)}>
          <div style={{ display: "flex", gap: 8 }}>
            <Button variant="danger" onClick={runCleanup}> {pulseT("Delete old data")} </Button>
            <Button variant="outline" onClick={() => setConfirmCleanup(false)}> {pulseT("Cancel")} </Button>
          </div>
        </Dialog>
      )}
      {confirmErase && (
        <Dialog title={pulseT("Erase this visitor?")}
          description={pulseT("Their sessions, events, properties, replays and error events on this website will be deleted. This cannot be undone.")}
          onClose={() => setConfirmErase(false)}>
          <div style={{ display: "flex", gap: 8 }}>
            <Button variant="danger" onClick={erase}> {pulseT("Erase visitor")} </Button>
            <Button variant="outline" onClick={() => setConfirmErase(false)}> {pulseT("Cancel")} </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

type ImportData = {
  presets: { value: string; label: string; columns: string[] }[];
  history: {
    id: string; source: string; rowsImported: number; rowsSkipped: number;
    errors: { row: number; reason: string }[]; createdAt: string;
  }[];
};

const SAMPLES: Record<string, string> = {
  pulse: "created_at,url_path,event_name,referrer_domain,browser,os,device,country,distinct_id\n2026-12-01T09:30:00Z,/products,,google.com,Chrome,Windows,desktop,IN,user-42\n2026-12-01T09:34:00Z,/checkout,purchase,,Chrome,Windows,desktop,IN,user-42",
  spreadsheet: "date,page,event,source,browser,device,country,user id\n2026-12-01,/posts/small-gardens,,newsletter,Safari,mobile,GB,reader-7\n2026-12-02,/about,newsletter-signup,newsletter,Safari,mobile,GB,reader-7",
  serverlog: "time,path,referer,browser,device,country,visitor\n2026-12-01T08:00:00Z,/install,duckduckgo.com,Firefox,desktop,DE,visitor-9",
};

export function ImportView({ websiteId }: { websiteId: string }) {
  const [data, setData] = useState<ImportData | null>(null);
  const [preset, setPreset] = useState("pulse");
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [resultErrors, setResultErrors] = useState<{ row: number; reason: string }[]>([]);
  const [preview, setPreview] = useState<{
    rowsTotal: number; rowsValid: number; rowsSkipped: number;
    wouldImport: number; duplicates: number; alreadyImportedFile: boolean;
    sample: { date: string; path: string; event: string | null }[];
    errors: { row: number; reason: string }[];
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<ImportData>(`/api/pulse/websites/${websiteId}/import`));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load import history"));
    }
  }, [websiteId]);

  useEffect(() => { load(); }, [load]);

  const readFile = async (file: File) => {
    if (file.size > 2_000_000) { setError(pulseT("That file is over 2 MB. Split it and import in parts.")); return; }
    setCsv(await file.text());
    setPreview(null);
    setFileName(file.name);
    setError("");
  };

  const runPreview = async () => {
    setBusy(true); setResultErrors([]);
    try {
      const result = await api<NonNullable<typeof preview>>(
        `/api/pulse/websites/${websiteId}/import`, {
          method: "POST",
          body: JSON.stringify({ source: preset, csv, mode: "preview" }),
        });
      setPreview(result);
      setNotice(result.alreadyImportedFile
        ? pulseT("This exact file was imported before. Importing it again adds nothing.")
        : pulseT("Preview only. Nothing was written."));
      setError("");
    } catch (err) {
      setPreview(null);
      setError(err instanceof Error ? err.message : pulseT("Preview failed"));
    } finally { setBusy(false); }
  };

  const run = async () => {
    setBusy(true); setResultErrors([]);
    try {
      const result = await api<{
        rowsImported: number; rowsSkipped: number; duplicates: number;
        alreadyImportedFile: boolean;
        errors: { row: number; reason: string }[];
      }>(`/api/pulse/websites/${websiteId}/import`, {
        method: "POST", body: JSON.stringify({ source: preset, csv, mode: "import" }),
      });
      setPreview(null);
      setNotice(result.alreadyImportedFile && result.rowsImported === 0
        ? pulseT("This exact file was already imported, so nothing was added.")
        : pulseT("Imported {0} rows. Skipped {1}{2}.", [formatNumber(result.rowsImported), formatNumber(result.rowsSkipped), result.duplicates ? `, including ${formatNumber(result.duplicates)} already imported` : ""]));
      setResultErrors(result.errors || []);
      setError("");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Import failed"));
    } finally { setBusy(false); }
  };

  const activePreset = data?.presets.find((p) => p.value === preset);
  const rowCount = csv.trim() ? Math.max(0, csv.trim().split("\n").length - 1) : 0;

  return (
    <>
      <PageHead title={pulseT("CSV importer")}
        description={pulseT("Bring historical pageviews and events in from a file. Rows are checked first, and bad rows are skipped with a reason.")} />
      <LoadError error={error} onRetry={load} />
      {notice && <p className="small" role="status">{notice}</p>}
      <div className="grid-2" style={{ marginBottom: 16 }}>
        <section className="card" aria-label={pulseT("Import a file")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Import")} </h2>
          <div className="field" style={{ marginBottom: 12 }}>
            <span className="field-label"> {pulseT("File format")} </span>
            <CustomSelect label={pulseT("Import preset")} value={preset}
              onChange={(value) => { setPreset(value); setPreview(null); }}
              options={(data?.presets || [
                { value: "pulse", label: pulseT("Pulse export") },
                { value: "spreadsheet", label: pulseT("Spreadsheet") },
                { value: "serverlog", label: pulseT("Server log summary") },
              ]).map((p) => ({ value: p.value, label: p.label }))} />
          </div>
          {activePreset && (
            <p className="muted small">
               {pulseT("Expected columns:")} {activePreset.columns.join(", ")} {pulseT(". Only the date and page columns are required. Extra columns are ignored.")}
</p>
          )}
          <div
            role="button" tabIndex={0} aria-label={pulseT("Choose a CSV file")}
            onClick={() => fileRef.current?.click()}
            onKeyDown={(e) => { if (e.key === "Enter") fileRef.current?.click(); }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) readFile(f); }}
            style={{
              border: "1px dashed var(--border-strong)", borderRadius: 16,
              padding: "22px 16px", textAlign: "center", cursor: "pointer", marginBottom: 12,
            }}>
            <FileUp size={24} style={{ color: "var(--muted)" }} />
            <p className="small" style={{ margin: "6px 0 0" }}>
              {fileName || pulseT("Drop a CSV file here, or click to choose one")}
            </p>
            <p className="small muted" style={{ margin: "2px 0 0" }}> {pulseT("Up to 2 MB and 10,000 rows at a time")} </p>
          </div>
          <input ref={fileRef} type="file" accept=".csv,text/csv" hidden
            aria-label={pulseT("CSV file")}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) readFile(f); }} />
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="import-csv"> {pulseT("Or paste CSV text")} </label>
            <textarea id="import-csv" className="input" rows={7} value={csv} wrap="off" spellCheck={false}
              placeholder={SAMPLES[preset]}
              onChange={(e) => { setCsv(e.target.value); setFileName(""); setPreview(null); }}
              style={{ fontFamily: "monospace", fontSize: 13, resize: "vertical" }} />
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <Button variant="outline" disabled={busy || !csv.trim()} onClick={runPreview}>
               {pulseT("Preview rows")}
</Button>
            <Button variant="primary" disabled={busy || !csv.trim()} onClick={run}>
              <FileUp size={15} /> {busy ? pulseT("Working") : pulseT("Import rows")}
            </Button>
            <Button variant="outline" size="sm"
              onClick={() => { setCsv(SAMPLES[preset]); setPreview(null); }}>
               {pulseT("Use the sample")}
</Button>
            {rowCount > 0 && <span className="muted small">{formatNumber(rowCount)}  {pulseT("data rows ready")} </span>}
          </div>
          {preview && (
            <div style={{ marginTop: 14 }} aria-label={pulseT("Import preview")}>
              <p className="small" style={{ fontWeight: 600, marginBottom: 6 }}>
                 {pulseT("Preview:")} {formatNumber(preview.wouldImport)}  {pulseT("rows would be added,")} {" "}
                {formatNumber(preview.duplicates)}  {pulseT("already present,")} {" "}
                {formatNumber(preview.rowsSkipped)}  {pulseT("skipped.")}
</p>
              {preview.sample.length > 0 && (
                <div className="table-wrap">
                  <table className="data-table" style={{ minWidth: 0 }}>
                    <thead><tr><th> {pulseT("Date")} </th><th> {pulseT("Page")} </th><th> {pulseT("Event")} </th></tr></thead>
                    <tbody>
                      {preview.sample.map((row, index) => (
                        <tr key={index}>
                          <td style={{ whiteSpace: "nowrap" }}>{new Date(row.date).toLocaleDateString(getStoredLocale())}</td>
                          <td>{row.path}</td>
                          <td>{row.event || pulseT("Pageview")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {preview.errors.length > 0 && (
                <ul className="small muted" style={{ margin: "8px 0 0", paddingLeft: 18 }}>
                  {preview.errors.slice(0, 10).map((e) => (
                    <li key={e.row}> {pulseT("Row")} {e.row}: {e.reason}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {resultErrors.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <p className="small" style={{ fontWeight: 600 }}> {pulseT("Skipped rows")} </p>
              <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>
                {resultErrors.slice(0, 10).map((e) => (
                  <li key={e.row}> {pulseT("Row")} {e.row}: {e.reason}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
        <section className="card" aria-label={pulseT("Import history")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("History")} </h2>
          {!data || data.history.length === 0 ? (
            <div className="empty"> {pulseT("No imports yet. Past imports and their skipped rows will show here.")} </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table" style={{ minWidth: 0 }}>
                <thead><tr><th> {pulseT("When")} </th><th> {pulseT("Format")} </th><th className="num"> {pulseT("Imported")} </th><th className="num"> {pulseT("Skipped")} </th></tr></thead>
                <tbody>
                  {data.history.map((row) => (
                    <tr key={row.id}>
                      <td style={{ whiteSpace: "nowrap" }}>
                        {formatDateTime(row.createdAt, {
                          month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
                        })}
                      </td>
                      <td>{data.presets.find((p) => p.value === row.source)?.label || row.source}</td>
                      <td className="num">{formatNumber(row.rowsImported)}</td>
                      <td className="num">{formatNumber(row.rowsSkipped)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="muted small">
             {pulseT("Imported rows are tagged as imported, so they can be told apart from live traffic. The same file, or the same rows in a different order, do not double the numbers. Preview first if the file came from somewhere new.")}
</p>
        </section>
      </div>
    </>
  );
}

type ExportJob = {
  id: string; name: string; destination: string; format: string;
  config: Record<string, string | number>; enabled: boolean; lastRunAt: string | null;
};
type ExportLog = {
  id: string; jobId: string; destination: string; format: string;
  rowsExported: number; bytes: number; status: string; error: string | null;
  fileName: string | null; createdAt: string;
};

const DESTINATION_LABELS: Record<string, string> = {
  local: "Local folder", s3: "S3 bucket", bigquery: "BigQuery dataset",
};

export function ExportsView({ websiteId }: { websiteId: string }) {
  const [jobs, setJobs] = useState<ExportJob[]>([]);
  const [logs, setLogs] = useState<ExportLog[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<ExportJob | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({
    name: "", destination: "local", format: "ndjson",
    bucket: "", region: "us-east-1", endpoint: "", accessKeyId: "",
    secretAccessKey: "", projectId: "", dataset: "", table: "pulse_events",
    serviceAccountEmail: "", privateKey: "", location: "",
    prefix: "", lookbackDays: "30", scheduleHours: "0",
  });
  const [running, setRunning] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await api<{ jobs: ExportJob[]; logs: ExportLog[] }>(
        `/api/pulse/websites/${websiteId}/exports`);
      setJobs(data.jobs); setLogs(data.logs); setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load export jobs"));
    }
  }, [websiteId]);

  useEffect(() => { load(); }, [load]);

  const openCreate = () => {
    setEditing(null); setCreating(true);
    setForm({
      name: "", destination: "local", format: "ndjson",
      bucket: "", region: "us-east-1", endpoint: "", accessKeyId: "",
      secretAccessKey: "", projectId: "", dataset: "", table: "pulse_events",
      serviceAccountEmail: "", privateKey: "", location: "",
      prefix: "", lookbackDays: "30", scheduleHours: "0",
    });
  };
  const openEdit = (job: ExportJob) => {
    setCreating(false); setEditing(job);
    setForm({
      name: job.name, destination: job.destination, format: job.format,
      bucket: String(job.config.bucket || ""), region: String(job.config.region || "us-east-1"),
      endpoint: String(job.config.endpoint || ""),
      accessKeyId: String(job.config.accessKeyId || ""),
      secretAccessKey: String(job.config.secretAccessKey || job.config.secretKey || ""),
      projectId: String(job.config.projectId || ""), dataset: String(job.config.dataset || ""),
      table: String(job.config.table || "pulse_events"),
      serviceAccountEmail: String(job.config.serviceAccountEmail || ""),
      privateKey: String(job.config.privateKey || ""),
      location: String(job.config.location || ""),
      prefix: String(job.config.prefix || ""),
      lookbackDays: String(job.config.lookbackDays || "30"),
      scheduleHours: String(job.config.scheduleHours || "0"),
    });
  };

  const save = async () => {
    const config: Record<string, string | number> = {
      lookbackDays: Number(form.lookbackDays),
      scheduleHours: Number(form.scheduleHours),
    };
    if (form.destination === "s3") {
      config.bucket = form.bucket.trim();
      config.region = form.region.trim() || "us-east-1";
      if (form.endpoint.trim()) config.endpoint = form.endpoint.trim();
      config.accessKeyId = form.accessKeyId.trim();
      if (form.secretAccessKey) config.secretAccessKey = form.secretAccessKey;
    }
    if (form.destination === "bigquery") {
      config.projectId = form.projectId.trim();
      config.dataset = form.dataset.trim();
      config.table = form.table.trim() || "pulse_events";
      config.serviceAccountEmail = form.serviceAccountEmail.trim();
      if (form.privateKey) config.privateKey = form.privateKey;
      if (form.location.trim()) config.location = form.location.trim();
    }
    if (form.prefix.trim()) config.prefix = form.prefix.trim();
    try {
      if (editing) {
        await api(`/api/pulse/websites/${websiteId}/exports/${editing.id}`, {
          method: "PUT",
          body: JSON.stringify({
            name: form.name, destination: form.destination,
            format: form.format, config,
          }),
        });
        setNotice(pulseT("Export job saved."));
      } else {
        await api(`/api/pulse/websites/${websiteId}/exports`, {
          method: "POST",
          body: JSON.stringify({
            name: form.name, destination: form.destination,
            format: form.format, config,
          }),
        });
        setNotice(pulseT("Export job created. Run it to deliver the first file."));
      }
      setEditing(null); setCreating(false);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not save the export job"));
    }
  };

  const run = async (job: ExportJob) => {
    setRunning(job.id);
    try {
      const log = await api<ExportLog>(
        `/api/pulse/websites/${websiteId}/exports/${job.id}/run`, { method: "POST" });
      setNotice(log.status === "failed"
        ? pulseT("Export failed: {0}", [log.error || "unknown error"])
        : pulseT("{0} {1} with {2} rows ({3} bytes).", [log.status === "uploaded" ? "Uploaded" : log.status === "loaded" ? "Loaded" : "Wrote", log.fileName, formatNumber(log.rowsExported), formatNumber(log.bytes)]));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Export run failed"));
    } finally { setRunning(""); }
  };

  const toggle = async (job: ExportJob, enabled: boolean) => {
    try {
      await api(`/api/pulse/websites/${websiteId}/exports/${job.id}`, {
        method: "PUT", body: JSON.stringify({ enabled }),
      });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not update the export job"));
    }
  };

  const remove = async (job: ExportJob) => {
    try {
      await api(`/api/pulse/websites/${websiteId}/exports/${job.id}`, { method: "DELETE" });
      setNotice(pulseT("Deleted {0}. Files already written stay where they are.", [job.name]));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not delete the export job"));
    }
  };

  const formOpen = creating || editing !== null;

  return (
    <>
      <div className="page-header">
        <div>
          <h1> {pulseT("Warehouse export")} </h1>
          <p> {pulseT("Export jobs that deliver real event files to a local folder, an S3 bucket or a BigQuery table.")} </p>
        </div>
        <Button variant="primary" onClick={openCreate}><Plus size={16} />  {pulseT("New export")} </Button>
      </div>
      <LoadError error={error} onRetry={load} />
      {notice && <p className="small" role="status">{notice}</p>}

      <section className="card" style={{ marginBottom: 16 }} aria-label={pulseT("Export jobs")}>
        {jobs.length === 0 ? (
          <div className="empty">
            <p style={{ fontWeight: 600, color: "var(--text)" }}> {pulseT("No export jobs yet")} </p>
            <p className="small"> {pulseT("Create one, then run it to write an NDJSON or CSV file of the last 30 days of events.")} </p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr>
                <th> {pulseT("Job")} </th><th> {pulseT("Destination")} </th><th> {pulseT("Format")} </th><th> {pulseT("Last run")} </th><th> {pulseT("On")} </th><th />
              </tr></thead>
              <tbody>
                {jobs.map((job) => (
                  <tr key={job.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{job.name}</div>
                      <div className="small muted">
                        {job.destination === "s3"
                          ? pulseT("s3://{0}{1}", [job.config.bucket || "", job.config.prefix ? `/${job.config.prefix}` : ""])
                          : job.destination === "bigquery"
                            ? `${job.config.projectId || ""}.${job.config.dataset || ""}.${job.config.table || "pulse_events"}`
                            : pulseT("Server export folder")}
                        {Number(job.config.scheduleHours) > 0
                          ? pulseT(" · every {0} hours", [job.config.scheduleHours]) : pulseT(" · manual")}
                        {pulseT(" · last {0} days", [job.config.lookbackDays || 30])}
                      </div>
                    </td>
                    <td>{DESTINATION_LABELS[job.destination] || job.destination}</td>
                    <td>{job.format.toUpperCase()}</td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {job.lastRunAt ? formatDateTime(job.lastRunAt, {
                        month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
                      }) : pulseT("Never")}
                    </td>
                    <td>
                      <Toggle label={job.enabled ? "On" : "Off"} checked={job.enabled}
                        onChange={(v) => toggle(job, v)} />
                    </td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      <Button variant="outline" size="sm" disabled={!job.enabled || running === job.id}
                        title={!job.enabled ? "This job is switched off. Turn it on to run it."
                          : running === job.id ? "This job is already running" : undefined}
                        onClick={() => run(job)}>
                        <Play size={14} /> {running === job.id ? pulseT("Running") : pulseT("Run now")}
                      </Button>{" "}
                      <Button variant="quiet" size="sm" onClick={() => openEdit(job)}> {pulseT("Edit")} </Button>
                      <Button variant="quiet" size="sm" aria-label={`Delete ${job.name}`}
                        onClick={() => remove(job)}>
                        <Trash2 size={15} />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted small">
           {pulseT("Running a job delivers the file straight away: written to the server export folder, uploaded to the bucket, or loaded into the BigQuery table. Jobs with a schedule also run from the exports cron endpoint. Credentials are stored on the job and shown masked.")}
</p>
      </section>

      <section className="card" aria-label={pulseT("Export history")}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Run history")} </h2>
        {logs.length === 0 ? (
          <div className="empty"> {pulseT("No runs yet. Each run records its file, row count and size here.")} </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr>
                <th> {pulseT("When")} </th><th> {pulseT("File")} </th><th className="num"> {pulseT("Rows")} </th>
                <th className="num"> {pulseT("Size")} </th><th> {pulseT("Status")} </th>
              </tr></thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {formatDateTime(log.createdAt, {
                        month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
                      })}
                    </td>
                    <td style={{ overflowWrap: "anywhere" }}>{log.fileName || pulseT("No file")}</td>
                    <td className="num">{formatNumber(log.rowsExported)}</td>
                    <td className="num">{formatNumber(log.bytes)}  {pulseT("B")} </td>
                    <td>
                      {log.status === "written" ? pulseT("Written")
                        : log.status === "uploaded" ? pulseT("Uploaded")
                        : log.status === "loaded" ? pulseT("Loaded")
                        : log.status === "staged-locally" ? pulseT("Staged locally")
                        : pulseT("Failed{0}", [log.error ? `: ${log.error}` : ""])}
                      {log.destination === "local" && log.status === "written" && log.fileName && (
                        <>
                          {" "}
                          <a className="btn quiet sm"
                            href={`/api/pulse/websites/${websiteId}/exports/${log.jobId}/download?file=${encodeURIComponent(log.fileName)}`}>
                             {pulseT("Download")}
</a>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {formOpen && (
        <Dialog title={editing ? "Edit export job" : "New export job"}
          description={pulseT("Each run exports the chosen lookback of events, revenue included.")}
          onClose={() => { setEditing(null); setCreating(false); }}>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="export-name"> {pulseT("Name")} </label>
            <input id="export-name" className="input" value={form.name}
              placeholder={pulseT("Nightly events file")}
              onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 12, marginBottom: 12 }}>
            <div className="field">
              <span className="field-label"> {pulseT("Destination")} </span>
              <CustomSelect label={pulseT("Export destination")} value={form.destination} minWidth={150}
                options={[
                  { value: "local", label: pulseT("Local folder") },
                  { value: "s3", label: pulseT("S3 bucket") },
                  { value: "bigquery", label: pulseT("BigQuery dataset") },
                ]}
                onChange={(v) => setForm({ ...form, destination: v })} />
            </div>
            <div className="field">
              <span className="field-label"> {pulseT("Format")} </span>
              <CustomSelect label={pulseT("Export format")} value={form.format} minWidth={150}
                options={[
                  { value: "ndjson", label: pulseT("NDJSON") },
                  { value: "csv", label: pulseT("CSV") },
                ]}
                onChange={(v) => setForm({ ...form, format: v })} />
            </div>
          </div>
          {form.destination === "s3" && (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 12, marginBottom: 12 }}>
                <div className="field">
                  <label htmlFor="export-bucket"> {pulseT("Bucket")} </label>
                  <input id="export-bucket" className="input" value={form.bucket}
                    placeholder={pulseT("my-analytics-bucket")}
                    onChange={(e) => setForm({ ...form, bucket: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="export-region"> {pulseT("Region")} </label>
                  <input id="export-region" className="input" value={form.region}
                    placeholder={pulseT("us-east-1")}
                    onChange={(e) => setForm({ ...form, region: e.target.value })} />
                </div>
              </div>
              <div className="field" style={{ marginBottom: 12 }}>
                <label htmlFor="export-endpoint"> {pulseT("Endpoint (optional, for S3-compatible storage)")} </label>
                <input id="export-endpoint" className="input" value={form.endpoint}
                  placeholder="https://storage.example.com"
                  onChange={(e) => setForm({ ...form, endpoint: e.target.value })} />
              </div>
              <div className="field" style={{ marginBottom: 12 }}>
                <label htmlFor="export-access-key"> {pulseT("Access key id")} </label>
                <input id="export-access-key" className="input" value={form.accessKeyId}
                  autoComplete="off"
                  onChange={(e) => setForm({ ...form, accessKeyId: e.target.value })} />
              </div>
              <div className="field" style={{ marginBottom: 12 }}>
                <label htmlFor="export-secret"> {pulseT("Secret access key")} </label>
                <input id="export-secret" className="input" type="password" value={form.secretAccessKey}
                  placeholder={pulseT("Stored on the job, shown masked")} autoComplete="off"
                  onChange={(e) => setForm({ ...form, secretAccessKey: e.target.value })} />
                <p className="muted small"> {pulseT("Leave the masked value as it is to keep the saved secret.")} </p>
              </div>
            </>
          )}
          {form.destination === "bigquery" && (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 12, marginBottom: 12 }}>
                <div className="field">
                  <label htmlFor="export-project"> {pulseT("Project id")} </label>
                  <input id="export-project" className="input" value={form.projectId}
                    placeholder={pulseT("my-project")}
                    onChange={(e) => setForm({ ...form, projectId: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="export-dataset"> {pulseT("Dataset")} </label>
                  <input id="export-dataset" className="input" value={form.dataset}
                    placeholder={pulseT("analytics")}
                    onChange={(e) => setForm({ ...form, dataset: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="export-table"> {pulseT("Table")} </label>
                  <input id="export-table" className="input" value={form.table}
                    placeholder={pulseT("pulse_events")}
                    onChange={(e) => setForm({ ...form, table: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="export-location"> {pulseT("Location (optional)")} </label>
                  <input id="export-location" className="input" value={form.location}
                    placeholder={pulseT("US")}
                    onChange={(e) => setForm({ ...form, location: e.target.value })} />
                </div>
              </div>
              <div className="field" style={{ marginBottom: 12 }}>
                <label htmlFor="export-service-email"> {pulseT("Service account email")} </label>
                <input id="export-service-email" className="input" value={form.serviceAccountEmail}
                  placeholder={pulseT("pulse-export@my-project.iam.gserviceaccount.com")}
                  onChange={(e) => setForm({ ...form, serviceAccountEmail: e.target.value })} />
              </div>
              <div className="field" style={{ marginBottom: 12 }}>
                <label htmlFor="export-private-key"> {pulseT("Service account private key")} </label>
                <textarea id="export-private-key" className="input" rows={4} value={form.privateKey}
                  placeholder={pulseT("Stored on the job, shown masked")} autoComplete="off"
                  onChange={(e) => setForm({ ...form, privateKey: e.target.value })} />
                <p className="muted small">
                   {pulseT("Paste the private_key value from the service account JSON file. Leave the masked value as it is to keep the saved key.")}
</p>
              </div>
            </>
          )}
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="export-prefix"> {pulseT("File prefix (optional)")} </label>
            <input id="export-prefix" className="input" value={form.prefix}
              placeholder={pulseT("northwind")}
              onChange={(e) => setForm({ ...form, prefix: e.target.value })} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 12, marginBottom: 12 }}>
            <div className="field">
              <span className="field-label"> {pulseT("Lookback")} </span>
              <CustomSelect label={pulseT("Export lookback")} value={form.lookbackDays} minWidth={150}
                options={[
                  { value: "1", label: pulseT("Last 1 day") },
                  { value: "7", label: pulseT("Last 7 days") },
                  { value: "30", label: pulseT("Last 30 days") },
                  { value: "90", label: pulseT("Last 90 days") },
                  { value: "365", label: pulseT("Last 365 days") },
                ]}
                onChange={(v) => setForm({ ...form, lookbackDays: v })} />
            </div>
            <div className="field">
              <span className="field-label"> {pulseT("Schedule")} </span>
              <CustomSelect label={pulseT("Export schedule")} value={form.scheduleHours} minWidth={150}
                options={[
                  { value: "0", label: pulseT("Manual only") },
                  { value: "24", label: pulseT("Every 24 hours") },
                  { value: "168", label: pulseT("Every 7 days") },
                ]}
                onChange={(v) => setForm({ ...form, scheduleHours: v })} />
            </div>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <Button variant="primary" disabled={!form.name.trim()} onClick={save}>
              {editing ? pulseT("Save job") : pulseT("Create job")}
            </Button>
            <Button variant="outline" onClick={() => { setEditing(null); setCreating(false); }}>
               {pulseT("Cancel")}
</Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
