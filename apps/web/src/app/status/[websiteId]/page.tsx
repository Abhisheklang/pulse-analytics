import { notFound } from "next/navigation";
import { publicStatusData } from "@/server/batch3";
import { LocalDateTime } from "@/components/pulse-shared";

export const dynamic = "force-dynamic";

// Public status page. It answers only when the owner switched it on
// for this website, under a slug with a random suffix, or through the
// older token address. Anything else is a plain 404. It shows state,
// uptime, downtime and incident times, and nothing about visitors,
// monitor addresses or probe errors.
export default async function StatusPage({
  params, searchParams,
}: {
  params: Promise<{ websiteId: string }>;
  searchParams: Promise<{ token?: string }>;
}) {
  const { websiteId } = await params;
  const { token } = await searchParams;
  const data = await publicStatusData(websiteId, token || null).catch((err) => {
    console.error("status page load failed", err);
    return null;
  });
  if (!data) notFound();
  const stateLabel = data.state === "up" ? "Up"
    : data.state === "down" ? "Down"
      : data.state === "not-monitored" ? "Not monitored" : "No checks yet";
  const stateColor = data.state === "up" ? "var(--success-text)" : data.state === "down" ? "var(--danger-text)" : "var(--muted)";
  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: "48px 20px" }}>
      <p className="muted small" style={{ marginBottom: 4 }}>Status</p>
      <h1 style={{ fontSize: 30, margin: "0 0 4px" }}>{data.name}</h1>
      {data.domain && <p className="muted" style={{ marginTop: 0 }}>{data.domain}</p>}
      <section className="card" style={{ marginTop: 24 }} aria-label="Current state">
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <span aria-hidden style={{
            width: 14, height: 14, borderRadius: 7, background: stateColor, flex: "none",
          }} />
          <strong style={{ fontSize: 20 }}>{stateLabel}</strong>
          <span className="muted small">
            {data.lastCheckedAt
              ? <>Last checked <LocalDateTime value={data.lastCheckedAt} /></>
              : "No checks recorded yet"}

          </span>
        </div>
        <div className="mini-stats" style={{ "--mini-cols": 4 } as React.CSSProperties}>
          <div>
            <div className="eyebrow">Uptime, 24 hours</div>
            <div className="stat-value">{data.uptime24h === null ? "No data" : `${data.uptime24h}%`}</div>
          </div>
          <div>
            <div className="eyebrow">Uptime, 30 days</div>
            <div className="stat-value">{data.uptime30d === null ? "No data" : `${data.uptime30d}%`}</div>
          </div>
          <div>
            <div className="eyebrow">Down time, 24 hours</div>
            <div className="stat-value">{data.downtime24hMinutes} min</div>
          </div>
          <div>
            <div className="eyebrow">Down time, 30 days</div>
            <div className="stat-value">{data.downtime30dMinutes} min</div>
          </div>
        </div>
      </section>
      <section className="card" style={{ marginTop: 16 }} aria-label="Recent checks">
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Recent checks</h2>
        {data.recentChecks.length ? (
          <div className="table-wrap">
            <table className="data-table" style={{ minWidth: 0 }}>
              <thead><tr><th>When</th><th>Result</th></tr></thead>
              <tbody>
                {data.recentChecks.slice(0, 10).map((check: { createdAt: string; up: boolean }, index: number) => (
                  <tr key={index}>
                    <td><LocalDateTime value={check.createdAt} /></td>
                    <td>{check.up ? "Up" : "Down"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="empty">No checks recorded yet</div>}
      </section>
      {data.incidents.length > 0 && (
        <section className="card" style={{ marginTop: 16 }} aria-label="Incidents">
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Incidents</h2>
          <ul className="timeline">
            {data.incidents.map((incident: { startedAt: string; endedAt: string | null }, index: number) => (
              <li key={index}>
                <span className="timeline-dot warn" aria-hidden />
                <span>
                  Down from <LocalDateTime value={incident.startedAt} />
                  {incident.endedAt
                    ? <> to <LocalDateTime value={incident.endedAt} /></>
                    : ", still open"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
