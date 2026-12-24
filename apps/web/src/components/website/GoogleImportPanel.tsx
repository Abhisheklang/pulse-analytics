"use client";
import { translate as pulseT, translateOptions as pulseOptions, getStoredLocale } from "../../i18n";
import { formatDateTime } from "@/i18n";
import { useCallback, useEffect, useState } from "react";
import { CustomSelect } from "@pulse/ui";
import { api, formatNumber } from "@/lib/api";

// GA4 import panel. Real OAuth connection to Google, property choice,
// date range import into Pulse events, import history, forget and
// disconnect. When the install has no Google credentials the panel
// names the exact setup step instead of showing dead controls.

type Status = {
  configured: boolean; connected: boolean; email: string | null;
  connectedAt: string | null; propertyId: string | null;
  propertyName: string | null; searchConsoleSite: string | null;
  importedEvents: number; note: string;
  history: {
    id: string; rowsImported: number; rowsSkipped: number;
    errors: { row: number; reason: string }[]; createdAt: string;
  }[];
};

type Property = { propertyId: string; displayName: string; accountName: string };

const RANGES = [
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
  { value: "180", label: "Last 180 days" },
  { value: "365", label: "Last year" },
];

const iso = (daysAgo: number) =>
  new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);

export function GoogleImportPanel({ websiteId }: { websiteId: string }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [properties, setProperties] = useState<Property[]>([]);
  const [propertiesError, setPropertiesError] = useState("");
  const [propertyId, setPropertyId] = useState("");
  const [range, setRange] = useState("90");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      const next = await api<Status>(`/api/google/status?websiteId=${websiteId}`);
      setStatus(next);
      setPropertyId(next.propertyId || "");
      setError("");
      if (next.connected) {
        const listed = await api<{
          properties: Property[]; propertiesError: string | null;
        }>(`/api/google/properties?websiteId=${websiteId}`);
        setProperties(listed.properties);
        setPropertiesError(listed.propertiesError || "");
        if (!next.propertyId && listed.properties[0]) {
          setPropertyId(listed.properties[0].propertyId);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load the Google connection"));
    }
  }, [websiteId]);

  useEffect(() => { load(); }, [load]);

  const runImport = async () => {
    setBusy("import"); setError(""); setNotice("");
    try {
      const property = properties.find((p) => p.propertyId === propertyId);
      await api("/api/google/status", {
        method: "PUT",
        body: JSON.stringify({
          websiteId, propertyId,
          propertyName: property?.displayName || null,
        }),
      });
      const result = await api<{
        rowsImported: number; duplicates: number; pageviewsTotal: number;
        errors: { reason: string }[];
      }>("/api/google/import", {
        method: "POST",
        body: JSON.stringify({
          websiteId, propertyId,
          startDate: iso(Number(range)), endDate: iso(0),
        }),
      });
      setNotice(
        `Imported ${formatNumber(result.rowsImported)} pageviews from GA4`
        + (result.duplicates
          ? `, ${formatNumber(result.duplicates)} were already here` : "")
        + `. Google reported ${formatNumber(result.pageviewsTotal)} pageviews in the range.`
        + (result.errors.length ? ` ${result.errors.map((e) => e.reason).join(" ")}` : ""),
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("The GA4 import failed"));
    } finally { setBusy(""); }
  };

  const forget = async () => {
    setBusy("forget"); setError(""); setNotice("");
    try {
      const result = await api<{ eventsDeleted: number; sessionsDeleted: number }>(
        "/api/google/forget",
        { method: "POST", body: JSON.stringify({ websiteId }) },
      );
      setNotice(pulseT("Removed {0} imported pageviews and {1} imported sessions. Collected data and CSV imports are untouched.", [formatNumber(result.eventsDeleted), formatNumber(result.sessionsDeleted)]));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not remove the import"));
    } finally { setBusy(""); }
  };

  const disconnect = async () => {
    setBusy("disconnect"); setError(""); setNotice("");
    try {
      await api("/api/google/disconnect", {
        method: "POST", body: JSON.stringify({ websiteId }),
      });
      setNotice(pulseT("Google is disconnected from this website. Imported data stays until you remove it."));
      setProperties([]);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not disconnect Google"));
    } finally { setBusy(""); }
  };

  return (
    <section className="card" aria-label={pulseT("Google Analytics import")} style={{ marginBottom: 16 }}>
      <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Google Analytics 4 import")} </h2>
      {error && <p className="error-text" role="alert">{error}</p>}
      {notice && <p className="small" role="status">{notice}</p>}
      {!status && !error && <p className="muted small"> {pulseT("Checking the Google connection")} </p>}
      {status && !status.configured && (
        <p className="muted small" style={{ marginBottom: 0 }}>
           {pulseT("Google is not configured on this install yet. An admin creates an OAuth client in Google Cloud Console, sets GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, registers the callback address from docs/google-and-sso.md, and restarts Pulse. Then this panel connects a Google account and imports GA4 history.")}
</p>
      )}
      {status?.configured && !status.connected && (
        <>
          <p className="muted small">
             {pulseT("Connect the Google account that can read this site in GA4 and Search Console. Pulse asks for read-only access and stores the tokens encrypted on this server.")}
</p>
          <a className="btn primary" href={`/api/google/connect?websiteId=${websiteId}`}>
             {pulseT("Connect Google")}
</a>
        </>
      )}
      {status?.connected && (
        <>
          <p className="muted small">
             {pulseT("Connected")} {status.email ? pulseT(" as {0}", [status.email]) : ""}
            {status.connectedAt
              ? pulseT(" on {0}", [new Date(status.connectedAt).toLocaleDateString(getStoredLocale())]) : ""}.
            {" "}{formatNumber(status.importedEvents)}  {pulseT("imported pageviews are in Pulse.")}
</p>
          {propertiesError && <p className="error-text" role="alert">{propertiesError}</p>}
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "end" }}>
            <div className="field">
              <span className="field-label"> {pulseT("GA4 property")} </span>
              <CustomSelect label={pulseT("GA4 property")} value={propertyId}
                options={properties.length
                  ? properties.map((p) => ({
                    value: p.propertyId,
                    label: p.accountName
                      ? `${p.displayName} (${p.accountName})` : p.displayName,
                  }))
                  : [{ value: "", label: pulseT("No properties on this account") }]}
                onChange={setPropertyId} minWidth={260} />
            </div>
            <div className="field">
              <span className="field-label"> {pulseT("Date range")} </span>
              <CustomSelect label={pulseT("Date range")} value={range} options={pulseOptions(RANGES)}
                onChange={setRange} minWidth={170} />
            </div>
            <button type="button" className="btn primary"
              disabled={!propertyId || busy !== ""} onClick={runImport}>
              {busy === "import" ? pulseT("Importing") : pulseT("Import from GA4")}
            </button>
          </div>
          <p className="muted small">
             {pulseT("GA4 returns daily totals by page and source, so imported pageviews carry the right day, page and source, with times spread through the day. Running the same range again adds nothing twice.")}
</p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="btn quiet sm"
              disabled={busy !== "" || !status.importedEvents} onClick={forget}>
              {busy === "forget" ? pulseT("Removing") : pulseT("Remove GA4 import")}
            </button>
            <button type="button" className="btn quiet sm"
              disabled={busy !== ""} onClick={disconnect}>
              {busy === "disconnect" ? pulseT("Disconnecting") : pulseT("Disconnect Google")}
            </button>
          </div>
          {status.history.length > 0 && (
            <div className="table-wrap" style={{ marginTop: 14 }}>
              <table className="data-table" style={{ minWidth: 0 }}>
                <thead>
                  <tr><th> {pulseT("Import run")} </th><th className="num"> {pulseT("Pageviews added")} </th><th className="num"> {pulseT("Skipped")} </th></tr>
                </thead>
                <tbody>
                  {status.history.map((row) => (
                    <tr key={row.id}>
                      <td>{formatDateTime(row.createdAt)}</td>
                      <td className="num">{formatNumber(row.rowsImported)}</td>
                      <td className="num">{formatNumber(row.rowsSkipped)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      {status && <p className="muted small" style={{ marginBottom: 0 }}>{status.note}</p>}
    </section>
  );
}
