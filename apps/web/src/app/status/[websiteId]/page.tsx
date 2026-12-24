import { T } from "../../../i18n";
import { notFound } from "next/navigation";
import { publicStatusData } from "@/server/batch3";
import { LocalDateTime } from "@/components/pulse-shared";
import { cookies } from "next/headers";
import { serverMessages } from "@/i18n/server-messages";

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
  const savedLocale = (await cookies()).get("pulse-language")?.value || "en";
  const aria = (text: string) => serverMessages[savedLocale]?.[text] ?? text;
  const stateLabel = data.state === "up" ? "Up"
    : data.state === "down" ? "Down"
      : data.state === "not-monitored" ? "Not monitored" : "No checks yet";
  const stateColor = data.state === "up" ? "var(--success-text)" : data.state === "down" ? "var(--danger-text)" : "var(--muted)";
  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: "48px 20px" }}>
      <p className="muted small" style={{ marginBottom: 4 }}> <T text="Status" /> </p>
      <h1 style={{ fontSize: 30, margin: "0 0 4px" }}>{data.name}</h1>
      {data.domain && <p className="muted" style={{ marginTop: 0 }}>{data.domain}</p>}
      <section className="card" style={{ marginTop: 24 }} aria-label={aria("Current state")}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <span aria-hidden style={{
            width: 14, height: 14, borderRadius: 7, background: stateColor, flex: "none",
          }} />
          <strong style={{ fontSize: 20 }}><T text={stateLabel} /></strong>
          <span className="muted small">
            {data.lastCheckedAt
              ? <> <T text="Last checked" /> <LocalDateTime value={data.lastCheckedAt} /></>
              : <T text="No checks recorded yet" />}

          </span>
        </div>
        <div className="mini-stats" style={{ "--mini-cols": 4 } as React.CSSProperties}>
          <div>
            <div className="eyebrow"> <T text="Uptime, 24 hours" /> </div>
            <div className="stat-value">{data.uptime24h === null ? <T text="No data" /> : `${data.uptime24h}%`}</div>
          </div>
          <div>
            <div className="eyebrow"> <T text="Uptime, 30 days" /> </div>
            <div className="stat-value">{data.uptime30d === null ? <T text="No data" /> : `${data.uptime30d}%`}</div>
          </div>
          <div>
            <div className="eyebrow"> <T text="Down time, 24 hours" /> </div>
            <div className="stat-value">{data.downtime24hMinutes}  <T text="min" /> </div>
          </div>
          <div>
            <div className="eyebrow"> <T text="Down time, 30 days" /> </div>
            <div className="stat-value">{data.downtime30dMinutes}  <T text="min" /> </div>
          </div>
        </div>
      </section>
      <section className="card" style={{ marginTop: 16 }} aria-label={aria("Recent checks")}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}> <T text="Recent checks" /> </h2>
        {data.recentChecks.length ? (
          <div className="table-wrap">
            <table className="data-table" style={{ minWidth: 0 }}>
              <thead><tr><th> <T text="When" /> </th><th> <T text="Result" /> </th></tr></thead>
              <tbody>
                {data.recentChecks.slice(0, 10).map((check: { createdAt: string; up: boolean }, index: number) => (
                  <tr key={index}>
                    <td><LocalDateTime value={check.createdAt} /></td>
                    <td>{check.up ? <T text="Up" /> : <T text="Down" />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="empty"> <T text="No checks recorded yet" /> </div>}
      </section>
      {data.incidents.length > 0 && (
        <section className="card" style={{ marginTop: 16 }} aria-label={aria("Incidents")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> <T text="Incidents" /> </h2>
          <ul className="timeline">
            {data.incidents.map((incident: { startedAt: string; endedAt: string | null }, index: number) => (
              <li key={index}>
                <span className="timeline-dot warn" aria-hidden />
                <span>
                   <T text="Down from" /> <LocalDateTime value={incident.startedAt} />
                  {incident.endedAt
                    ? <> to <LocalDateTime value={incident.endedAt} /></>
                    : <T text=", still open" />}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
