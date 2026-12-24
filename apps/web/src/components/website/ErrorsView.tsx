"use client";
import { formatDateTime } from "@/i18n";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Bug, Check, EyeOff, RotateCcw, Search } from "lucide-react";
import { Button, CustomSelect } from "@pulse/ui";
import { MetricList } from "@pulse/ui";
import { api, formatNumber } from "@/lib/api";
import { BarSeries, Pagination, StatCells } from "@/components/AnalyticsControls";
import { LoadError, ReportHeader, useReportQuery } from "@/components/Reports";

type IssueRow = {
  id: string; title: string; status: string; firstSeenAt: string;
  lastSeenAt: string; occurrences: number; visitors: number;
};
type Stats = {
  occurrences: number; issues: number; visitors: number;
  handled: number; unresolved: number;
  series: { date: string; count: number }[];
};

export function statusChip(status: string) {
  const tone = status === "resolved"
    ? { background: "var(--success-bg)", color: "var(--success-text)" }
    : status === "ignored"
      ? { background: "var(--sunken)", color: "var(--muted)" }
      : { background: "var(--danger-bg)", color: "var(--danger-text)" };
  return (
    <span className="small" style={{
      ...tone, borderRadius: 999, padding: "2px 10px", fontWeight: 600, whiteSpace: "nowrap",
    }}>
      {status === "unresolved" ? "Unresolved" : status === "resolved" ? "Resolved" : "Ignored"}
    </span>
  );
}

export function ErrorsView({ websiteId }: { websiteId: string }) {
  const { range, setRange, filters, setFilters, ready, query } = useReportQuery();
  const [rows, setRows] = useState<IssueRow[]>([]);
  const [count, setCount] = useState(0);
  const [stats, setStats] = useState<Stats | null>(null);
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  const pageSize = 15;

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      if (status) params.set("status", status);
      if (search.trim()) params.set("search", search.trim());
      const [list, totals] = await Promise.all([
        api<{ data: IssueRow[]; count: number }>(
          `/api/websites/${websiteId}/errors?${query}&${params}`),
        api<Stats>(`/api/websites/${websiteId}/errors/stats?${query}`),
      ]);
      setRows(list.data); setCount(list.count); setStats(totals);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load errors");
    }
  }, [websiteId, query, ready, page, status, search]);

  useEffect(() => { load(); }, [load]);

  return (
    <>
      <ReportHeader websiteId={websiteId} title="Errors"
        description="Front-end errors from visitors, grouped so the same failure counts once."
        range={range} setRange={setRange} filters={filters} setFilters={setFilters} />
      <LoadError error={error} onRetry={load} />

      <StatCells cells={[
        { label: "Occurrences", value: formatNumber(stats?.occurrences || 0) },
        { label: "Issues", value: formatNumber(stats?.issues || 0) },
        { label: "Unresolved", value: formatNumber(stats?.unresolved || 0) },
        { label: "Visitors affected", value: formatNumber(stats?.visitors || 0) },
      ]} />

      <section className="card" style={{ marginBottom: 16 }} aria-label="Errors over time">
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Occurrences by day</h2>
        <BarSeries label="Error occurrences by day"
          data={(stats?.series || []).map((s) => ({ x: s.date, value: s.count }))} />
      </section>

      <section className="card" aria-label="Error issues">
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end", marginBottom: 12 }}>
          <div className="field" style={{ flex: 1, minWidth: 200 }}>
            <label htmlFor="error-search">Search</label>
            <div style={{ position: "relative" }}>
              <Search size={15} style={{ position: "absolute", left: 10, top: 12, color: "var(--muted)" }} />
              <input id="error-search" className="input" style={{ paddingLeft: 32 }}
                placeholder="Error message"
                value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
            </div>
          </div>
          <div className="field">
            <span className="field-label">Status</span>
            <CustomSelect label="Issue status" value={status}
              options={[
                { value: "", label: "All statuses" },
                { value: "unresolved", label: "Unresolved" },
                { value: "resolved", label: "Resolved" },
                { value: "ignored", label: "Ignored" },
              ]}
              onChange={(v) => { setStatus(v); setPage(1); }} />
          </div>
        </div>
        {rows.length === 0 ? (
          <div className="empty">
            <Bug size={28} style={{ color: "var(--muted)" }} />
            <p style={{ fontWeight: 600, color: "var(--text)" }}>No errors in this range</p>
            <p className="small">
              {search || status
                ? "Nothing matches those filters. Try clearing the search or status."
                : "The tracker reports uncaught errors automatically. Call pulse.captureError for handled ones."}
            </p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr>
                <th>Issue</th><th>Status</th>
                <th className="num">Occurrences</th><th className="num">Visitors</th>
                <th>Last seen</th>
              </tr></thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td style={{ maxWidth: 460 }}>
                      <Link prefetch={false} href={`/websites/${websiteId}/errors/${row.id}`}
                        style={{ fontWeight: 600, color: "var(--text)", overflowWrap: "anywhere" }}>
                        {row.title}
                      </Link>
                      <div className="small muted">
                        First seen {new Date(row.firstSeenAt).toLocaleDateString()}
                      </div>
                    </td>
                    <td>{statusChip(row.status)}</td>
                    <td className="num">{formatNumber(row.occurrences)}</td>
                    <td className="num">{formatNumber(row.visitors)}</td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {formatDateTime(row.lastSeenAt, {
                        month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={page} pageSize={pageSize} count={count} onPage={setPage} />
      </section>
    </>
  );
}

type IssueDetail = {
  id: string; title: string; status: string; firstSeenAt: string;
  lastSeenAt: string; resolvedAt: string | null; occurrences: number; visitors: number;
  series: { date: string; count: number }[];
  latest: {
    id: string; name: string; message: string; stack: string | null;
    handled: boolean; urlPath: string | null; release: string | null;
    environment: string | null; browser: string | null; os: string | null;
    device: string | null; sessionId: string | null; createdAt: string;
  } | null;
};
type Occurrence = {
  id: string; handled: boolean; urlPath: string | null; release: string | null;
  browser: string | null; os: string | null; device: string | null;
  sessionId: string | null; createdAt: string;
};

export function ErrorDetailView({ websiteId, issueId }: { websiteId: string; issueId: string }) {
  const { range, setRange, filters, setFilters, ready, query } = useReportQuery();
  const [issue, setIssue] = useState<IssueDetail | null>(null);
  const [events, setEvents] = useState<Occurrence[]>([]);
  const [eventCount, setEventCount] = useState(0);
  const [page, setPage] = useState(1);
  const [breakdown, setBreakdown] = useState("browser");
  const [values, setValues] = useState<{ value: string; count: number }[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const pageSize = 15;

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      const [detail, list, vals] = await Promise.all([
        api<IssueDetail>(`/api/websites/${websiteId}/errors/${issueId}?${query}`),
        api<{ data: Occurrence[]; count: number }>(
          `/api/websites/${websiteId}/errors/${issueId}/events?${query}&page=${page}&pageSize=${pageSize}`),
        api<{ value: string; count: number }[]>(
          `/api/websites/${websiteId}/errors/${issueId}/values?${query}&type=${breakdown}`),
      ]);
      setIssue(detail); setEvents(list.data); setEventCount(list.count); setValues(vals);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load this issue");
    }
  }, [websiteId, issueId, query, ready, page, breakdown]);

  useEffect(() => { load(); }, [load]);

  const setStatus = async (status: string) => {
    try {
      await api(`/api/websites/${websiteId}/errors/${issueId}`, {
        method: "PATCH", body: JSON.stringify({ status }),
      });
      setNotice(status === "resolved" ? "Marked resolved. It reopens if it happens again."
        : status === "ignored" ? "Ignored. It stays recorded but out of the way."
        : "Reopened.");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update this issue");
    }
  };

  return (
    <>
      <ReportHeader websiteId={websiteId} title="Error issue"
        description="One grouped failure, with where and how often it happens."
        range={range} setRange={setRange} filters={filters} setFilters={setFilters}
        actions={(
          <Link prefetch={false} className="btn outline" href={`/websites/${websiteId}/errors`}>
            <ArrowLeft size={16} /> All errors
          </Link>
        )} />
      <LoadError error={error} onRetry={load} />
      {notice && <p className="small" role="status">{notice}</p>}
      {!issue && !error && <div className="card empty">Loading issue</div>}
      {issue && (
        <>
          <section className="card" style={{ marginBottom: 16 }} aria-label="Issue summary">
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
              <h2 style={{ fontSize: 18, margin: 0, flex: 1, minWidth: 240, overflowWrap: "anywhere" }}>
                {issue.title}
              </h2>
              {statusChip(issue.status)}
            </div>
            <p className="muted small">
              First seen {formatDateTime(issue.firstSeenAt)} · Last seen{" "}
              {formatDateTime(issue.lastSeenAt)}
              {issue.resolvedAt ? ` · Resolved ${formatDateTime(issue.resolvedAt)}` : ""}
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {issue.status !== "resolved" && (
                <Button variant="primary" size="sm" onClick={() => setStatus("resolved")}>
                  <Check size={15} /> Mark resolved
                </Button>
              )}
              {issue.status !== "ignored" && (
                <Button variant="outline" size="sm" onClick={() => setStatus("ignored")}>
                  <EyeOff size={15} /> Ignore
                </Button>
              )}
              {issue.status !== "unresolved" && (
                <Button variant="outline" size="sm" onClick={() => setStatus("unresolved")}>
                  <RotateCcw size={15} /> Reopen
                </Button>
              )}
            </div>
          </section>

          <StatCells cells={[
            { label: "Occurrences", value: formatNumber(issue.occurrences) },
            { label: "Visitors affected", value: formatNumber(issue.visitors) },
            { label: "Status", value: issue.status === "unresolved" ? "Unresolved" : issue.status },
          ]} />

          <section className="card" style={{ marginBottom: 16 }} aria-label="Occurrences over time">
            <h2 style={{ fontSize: 16, marginTop: 0 }}>Occurrences by day</h2>
            <BarSeries label="Occurrences by day"
              data={issue.series.map((s) => ({ x: s.date, value: s.count }))} />
          </section>

          <div className="grid-2" style={{ marginBottom: 16 }}>
            <section className="card" aria-label="Latest occurrence">
              <h2 style={{ fontSize: 16, marginTop: 0 }}>Latest occurrence</h2>
              {issue.latest ? (
                <>
                  <dl className="kv-grid">
                    <div><dt>Page</dt><dd>{issue.latest.urlPath || "Unknown"}</dd></div>
                    <div><dt>When</dt><dd>{formatDateTime(issue.latest.createdAt)}</dd></div>
                    <div><dt>Browser</dt><dd>{[issue.latest.browser, issue.latest.os, issue.latest.device].filter(Boolean).join(", ") || "Unknown"}</dd></div>
                    <div><dt>Release</dt><dd>{issue.latest.release || "Not set"}{issue.latest.environment ? `, ${issue.latest.environment}` : ""}</dd></div>
                    <div><dt>Handled</dt><dd>{issue.latest.handled ? "Yes, reported by the site" : "No, uncaught"}</dd></div>
                  </dl>
                  {issue.latest.sessionId && (
                    <p style={{ marginBottom: 0 }}>
                      <Link prefetch={false} className="btn outline sm"
                        href={`/websites/${websiteId}/sessions/${issue.latest.sessionId}`}>
                        Visitor profile
                      </Link>
                    </p>
                  )}
                  {issue.latest.stack && (
                    <pre className="small" style={{
                      background: "var(--sunken)", borderRadius: 12, padding: 12,
                      overflowX: "auto", whiteSpace: "pre-wrap", overflowWrap: "anywhere",
                    }}>{issue.latest.stack}</pre>
                  )}
                </>
              ) : <div className="empty">No occurrences stored</div>}
            </section>
            <section className="card" aria-label="Breakdown">
              <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                <h2 style={{ fontSize: 16, margin: 0, flex: 1 }}>Breakdown</h2>
                <CustomSelect label="Breakdown field" value={breakdown} onChange={setBreakdown}
                  options={[
                    { value: "browser", label: "Browser" },
                    { value: "os", label: "Operating system" },
                    { value: "device", label: "Device" },
                    { value: "path", label: "Page" },
                    { value: "release", label: "Release" },
                    { value: "environment", label: "Environment" },
                  ]} />
              </div>
              <MetricList rows={values.map((v) => ({ label: v.value, value: v.count }))}
                emptyText="No occurrences in this range" />
            </section>
          </div>

          <section className="card" aria-label="Recent occurrences">
            <h2 style={{ fontSize: 16, marginTop: 0 }}>Recent occurrences</h2>
            {events.length === 0 ? (
              <div className="empty">No occurrences in this range</div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr>
                    <th>When</th><th>Page</th><th>Browser</th><th>Release</th><th>Visitor</th>
                  </tr></thead>
                  <tbody>
                    {events.map((event) => (
                      <tr key={event.id}>
                        <td style={{ whiteSpace: "nowrap" }}>
                          {formatDateTime(event.createdAt, {
                            month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
                          })}
                          {event.handled && <div className="small muted">Handled</div>}
                        </td>
                        <td>{event.urlPath || "Unknown"}</td>
                        <td>{[event.browser, event.device].filter(Boolean).join(", ") || "Unknown"}</td>
                        <td>{event.release || "Not set"}</td>
                        <td>
                          {event.sessionId ? (
                            <Link prefetch={false}
                              href={`/websites/${websiteId}/sessions/${event.sessionId}`}>
                              Profile
                            </Link>
                          ) : "Unknown"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pagination page={page} pageSize={pageSize} count={eventCount} onPage={setPage} />
          </section>
        </>
      )}
    </>
  );
}
