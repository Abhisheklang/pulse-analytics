"use client";
import { translate as pulseT } from "../i18n";
import { formatDateTime } from "@/i18n";
import { useCallback, useEffect, useState } from "react";
import { Ban, RefreshCw, Trash2 } from "lucide-react";
import { Button, CustomSelect } from "@pulse/ui";
import { api } from "@/lib/api";

type EmailLogRow = {
  id: string; to: string; subject: string; kind: string;
  status: string; error: string | null; createdAt: string;
};
type SuppressionRow = {
  id: string; email: string; reason: string | null; createdAt: string;
};

// Admin view of the sent-email log and the suppression list. Suppressed
// addresses are skipped before any logged send, including invitations.
export function EmailLogAdmin() {
  const [logs, setLogs] = useState<EmailLogRow[]>([]);
  const [suppressions, setSuppressions] = useState<SuppressionRow[]>([]);
  const [status, setStatus] = useState("all");
  const [email, setEmail] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    try {
      const query = status === "all" ? "" : `?status=${status}`;
      const data = await api<{ logs: EmailLogRow[]; suppressions: SuppressionRow[] }>(
        `/api/admin/email-log${query}`,
      );
      setLogs(data.logs);
      setSuppressions(data.suppressions);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load the email log"));
    }
  }, [status]);

  useEffect(() => { load(); }, [load]);

  const suppress = async () => {
    setError(""); setNote("");
    try {
      await api("/api/admin/email-log/suppression", {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), reason: reason.trim() || undefined }),
      });
      setEmail(""); setReason("");
      setNote("Address added to the suppression list. Pulse will not email it.");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not suppress that address"));
    }
  };

  const unsuppress = async (row: SuppressionRow) => {
    setError(""); setNote("");
    try {
      await api(`/api/admin/email-log/suppression?email=${encodeURIComponent(row.email)}`,
        { method: "DELETE" });
      setNote(`${row.email} removed from the suppression list.`);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not remove that address"));
    }
  };

  return (
    <div>
      {error && <p className="error-text" role="alert">{error}</p>}
      {note && <p className="muted" role="status">{note}</p>}

      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
        <CustomSelect label={pulseT("Email log status")} value={status} onChange={setStatus} options={[
          { value: "all", label: pulseT("All mail") },
          { value: "sent", label: pulseT("Sent") },
          { value: "failed", label: pulseT("Failed") },
          { value: "suppressed", label: pulseT("Suppressed") },
        ]} />
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw size={14} />  {pulseT("Refresh")}
</Button>
      </div>

      {!logs.length
        ? <p className="muted"> {pulseT("No mail recorded yet. Invitations, reports, alerts and test mail appear here once sent.")} </p>
        : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr><th> {pulseT("To")} </th><th> {pulseT("Subject")} </th><th> {pulseT("Kind")} </th><th> {pulseT("Status")} </th><th> {pulseT("When")} </th></tr>
              </thead>
              <tbody>
                {logs.map((row) => (
                  <tr key={row.id}>
                    <td>{row.to}</td>
                    <td>
                      {row.subject}
                      {row.error && (
                        <span className="muted small" style={{ display: "block" }}>{row.error}</span>
                      )}
                    </td>
                    <td>{row.kind}</td>
                    <td>{row.status}</td>
                    <td>{formatDateTime(row.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

      <h3 style={{ fontSize: 15, margin: "24px 0 8px" }}> {pulseT("Suppression list")} </h3>
      <p className="muted small">
         {pulseT("Pulse checks this list before sending logged mail and skips these addresses. Use it for addresses that bounce or ask not to be emailed.")}
</p>
      {suppressions.map((row) => (
        <div key={row.id} style={{
          display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap",
          padding: "8px 0", borderBottom: "1px solid var(--border)",
        }}>
          <Ban size={15} />
          <span style={{ flex: 1, minWidth: 180 }}>
            <strong style={{ display: "block" }}>{row.email}</strong>
            {row.reason && <span className="muted small">{row.reason}</span>}
          </span>
          <Button variant="quiet" size="sm" onClick={() => unsuppress(row)}
            aria-label={`Remove ${row.email} from the suppression list`}>
            <Trash2 size={14} />  {pulseT("Remove")}
</Button>
        </div>
      ))}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 14 }}>
        <div className="field" style={{ flex: 1, minWidth: 200 }}>
          <label htmlFor="suppress-email"> {pulseT("Email address")} </label>
          <input id="suppress-email" className="input" type="email" value={email}
            placeholder={pulseT("name@example.com")} autoComplete="email"
            onChange={(event) => setEmail(event.target.value)} />
        </div>
        <div className="field" style={{ flex: 1, minWidth: 200 }}>
          <label htmlFor="suppress-reason"> {pulseT("Reason")} </label>
          <input id="suppress-reason" className="input" value={reason}
            placeholder={pulseT("Bounced, or asked not to be emailed")}
            onChange={(event) => setReason(event.target.value)} />
        </div>
      </div>
      <Button variant="primary" onClick={suppress} disabled={!email.trim()}
        style={{ marginTop: 12 }}>
        <Ban size={15} />  {pulseT("Suppress address")}
</Button>
    </div>
  );
}
