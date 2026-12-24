"use client";
import { formatDateTime } from "@/i18n";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { Button, Dialog } from "@pulse/ui";
import { api, formatDuration, formatNumber } from "@/lib/api";
import { Pagination, StatCells } from "./AnalyticsControls";

type Profile = {
  id: string; distinctId: string | null; browser: string | null; os: string | null;
  device: string | null; screen: string | null; language: string | null;
  country: string | null; region: string | null; city: string | null;
  visits: number; views: number; events: number;
  firstSeen: string | null; lastSeen: string | null;
  entryPage: string | null; referrerDomain: string | null;
  utmSource: string | null; utmMedium: string | null; utmCampaign: string | null;
};
type ActivityRow = {
  id: string; createdAt: string; eventType: number; eventName: string | null;
  urlPath: string | null; pageTitle: string | null; referrerDomain: string | null;
  properties: { key: string; value: unknown; dataType: number }[];
};
type Property = { key: string; value: unknown; dataType: number };

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "Not set";
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

export default function SessionProfile({ websiteId, sessionId, onDeleted }: {
  websiteId: string; sessionId: string; onDeleted?: () => void;
}) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [activity, setActivity] = useState<{ data: ActivityRow[]; count: number }>({ data: [], count: 0 });
  const [properties, setProperties] = useState<Property[]>([]);
  const [sessionReplays, setSessionReplays] = useState<
    { visitId: string; startedAt: string; durationSeconds: number; pages: string[] }[]
  >([]);
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");
  const pageSize = 20;

  const load = useCallback(async () => {
    try {
      const [profileData, activityData, propertyData] = await Promise.all([
        api<Profile>(`/api/websites/${websiteId}/sessions/${sessionId}`),
        api<{ data: ActivityRow[]; count: number }>(
          `/api/websites/${websiteId}/sessions/${sessionId}/activity?page=${page}&pageSize=${pageSize}`,
        ),
        api<Property[]>(`/api/websites/${websiteId}/sessions/${sessionId}/properties`),
      ]);
      setProfile(profileData);
      api<{ visitId: string; startedAt: string; durationSeconds: number; pages: string[] }[]>(
        `/api/websites/${websiteId}/sessions/${sessionId}/replays`,
      ).then(setSessionReplays)
        .catch((err) => setError(
          `Replays for this visitor could not be loaded: ${
            err instanceof Error ? err.message : "the server did not answer"}`));
      setActivity(activityData);
      setProperties(propertyData);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load this visitor");
    }
  }, [websiteId, sessionId, page]);

  useEffect(() => { load(); }, [load]);

  const remove = async () => {
    try {
      await api(`/api/websites/${websiteId}/sessions/${sessionId}`, { method: "DELETE" });
      setConfirmDelete(false);
      if (onDeleted) onDeleted();
      else window.location.href = `/websites/${websiteId}/sessions`;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete this visitor");
      setConfirmDelete(false);
    }
  };

  if (error) return <div className="card empty"><p className="error-text">{error}</p></div>;
  if (!profile) return <div className="card empty">Loading visitor</div>;

  const place = [profile.city, profile.region, profile.country].filter(Boolean).join(", ") || "Unknown location";
  const deviceLine = [profile.browser, profile.os, profile.device].filter(Boolean).join(", ") || "Unknown device";

  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-start", marginBottom: 16 }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ fontSize: 18, fontWeight: 700 }}>
            {profile.distinctId || "Anonymous visitor"}
          </div>
          <div className="muted small">{place} · {deviceLine}</div>
        </div>
        <Button variant="danger" size="sm" onClick={() => setConfirmDelete(true)}>
          <Trash2 size={16} /> Delete visitor data
        </Button>
      </div>

      <StatCells cells={[
        { label: "Visits", value: formatNumber(profile.visits) },
        { label: "Pageviews", value: formatNumber(profile.views) },
        { label: "Events", value: formatNumber(profile.events) },
      ]} />

      {sessionReplays.length > 0 && (
        <section className="card" style={{ marginBottom: 16 }} aria-label="Recorded visits">
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Recorded visits</h2>
          <div style={{ display: "grid", gap: 8 }}>
            {sessionReplays.map((replay) => (
              <div key={replay.visitId} style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                <span style={{ flex: 1, minWidth: 200 }}>
                  {formatDateTime(replay.startedAt)} · {formatDuration(replay.durationSeconds)}
                  <span className="muted small"> · {replay.pages.join(", ") || "Unknown page"}</span>
                </span>
                <Link prefetch={false} className="btn outline sm"
                  href={`/websites/${websiteId}/replays/${replay.visitId}`}>
                  Watch replay
                </Link>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="grid-2" style={{ marginBottom: 16 }}>
        <section className="card" aria-label="Visitor details">
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Details</h2>
          <dl className="kv-grid">
            <div><dt>Distinct ID</dt><dd>{profile.distinctId || "Not identified"}</dd></div>
            <div><dt>Location</dt><dd>{place}</dd></div>
            <div><dt>Browser</dt><dd>{profile.browser || "Unknown"}</dd></div>
            <div><dt>System</dt><dd>{profile.os || "Unknown"}</dd></div>
            <div><dt>Device</dt><dd>{profile.device || "Unknown"}{profile.screen ? `, ${profile.screen}` : ""}</dd></div>
            <div><dt>Language</dt><dd>{profile.language || "Unknown"}</dd></div>
            <div><dt>First seen</dt><dd>{profile.firstSeen ? formatDateTime(profile.firstSeen) : "Unknown"}</dd></div>
            <div><dt>Last seen</dt><dd>{profile.lastSeen ? formatDateTime(profile.lastSeen) : "Unknown"}</dd></div>
            <div><dt>Entry page</dt><dd>{profile.entryPage || "Unknown"}</dd></div>
            <div><dt>Referrer</dt><dd>{profile.referrerDomain || "Direct"}</dd></div>
            {(profile.utmSource || profile.utmCampaign) && (
              <div><dt>Campaign</dt><dd>{[profile.utmSource, profile.utmMedium, profile.utmCampaign].filter(Boolean).join(" / ")}</dd></div>
            )}
          </dl>
        </section>
        <section className="card" aria-label="Session properties">
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Session properties</h2>
          {!properties.length
            ? <div className="empty">No identify properties for this visitor</div>
            : (
              <dl className="kv-grid">
                {properties.map((prop) => (
                  <div key={prop.key}><dt>{prop.key}</dt><dd>{formatValue(prop.value)}</dd></div>
                ))}
              </dl>
            )}
        </section>
      </div>

      <section className="card" aria-label="Activity timeline">
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Activity</h2>
        {!activity.data.length
          ? <div className="empty">No activity recorded</div>
          : (
            <ol className="timeline">
              {activity.data.map((row) => (
                <li key={row.id}>
                  <span className={`timeline-dot ${row.eventType === 2 ? "event" : ""}`} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "baseline" }}>
                      <strong>{row.eventType === 2 ? row.eventName : row.urlPath}</strong>
                      <span className="muted small">{formatDateTime(row.createdAt)}</span>
                      {row.properties.length > 0 && (
                        <button className="btn quiet sm" aria-expanded={expanded === row.id}
                          onClick={() => setExpanded(expanded === row.id ? null : row.id)}>
                          {expanded === row.id ? "Hide properties" : "Show properties"}
                        </button>
                      )}
                    </div>
                    <div className="muted small">
                      {row.eventType === 2
                        ? `On ${row.urlPath || "unknown page"}`
                        : row.pageTitle || "Pageview"}
                      {row.referrerDomain ? ` · from ${row.referrerDomain}` : ""}
                    </div>
                    {expanded === row.id && (
                      <dl className="kv-grid" style={{ marginTop: 8 }}>
                        {row.properties.map((prop) => (
                          <div key={prop.key}><dt>{prop.key}</dt><dd>{formatValue(prop.value)}</dd></div>
                        ))}
                      </dl>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
        <Pagination page={page} pageSize={pageSize} count={activity.count} onPage={setPage} />
      </section>

      {confirmDelete && (
        <Dialog title="Delete this visitor?" onClose={() => setConfirmDelete(false)}
          description="Their sessions, pageviews, events and properties for this website are erased. This cannot be undone.">
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button variant="outline" onClick={() => setConfirmDelete(false)}>Keep data</Button>
            <Button variant="danger" onClick={remove}>Delete visitor</Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
