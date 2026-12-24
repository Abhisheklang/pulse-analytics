"use client";
import { translate as pulseT } from "../../i18n";
import { copyText, COPY_FAILED, tabListKeyDown } from "@/components/pulse-shared";
import { formatDateTime } from "@/i18n";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bookmark, ChevronLeft, ChevronRight, Copy, Pause, Play, RotateCcw, RotateCw, Search, Trash2,
} from "lucide-react";
import { Button, CustomSelect, Dialog } from "@pulse/ui";
import { api, formatDuration, formatNumber } from "@/lib/api";
import { Pagination, StatCells } from "@/components/AnalyticsControls";
import { LoadError, ReportHeader, useReportQuery } from "@/components/Reports";
import { Toggle } from "@/components/Shares";

type ReplayRow = {
  visitId: string; sessionId: string; startedAt: string; durationSeconds: number;
  eventCount: number; pages: string[]; browser: string | null; os: string | null;
  device: string | null; country: string | null; city: string | null;
  distinctId: string | null; savedName: string | null;
};
type Recorder = { enabled: boolean; replay: boolean; heatmaps: boolean; sampleRate: number; masking: string };

export function ReplaysView({ websiteId }: { websiteId: string }) {
  const { range, setRange, filters, setFilters, ready, query } = useReportQuery();
  const [rows, setRows] = useState<ReplayRow[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState("all");
  const [search, setSearch] = useState("");
  const [minDuration, setMinDuration] = useState("0");
  const [recorder, setRecorder] = useState<Recorder | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);
  const pageSize = 15;

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      const params = new URLSearchParams({
        page: String(page), pageSize: String(pageSize), minDuration,
      });
      if (search.trim()) params.set("search", search.trim());
      if (tab === "saved") params.set("saved", "1");
      const data = await api<{ data: ReplayRow[]; count: number; recorder: Recorder }>(
        `/api/websites/${websiteId}/replays?${query}&${params}`,
      );
      setRows(data.data); setCount(data.count); setRecorder(data.recorder);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load replays"));
    }
  }, [websiteId, query, ready, page, minDuration, search, tab]);

  useEffect(() => { load(); }, [load]);

  const saveRecorder = async (next: Recorder) => {
    setRecorder(next);
    try {
      await api(`/api/websites/${websiteId}`, {
        method: "POST",
        body: JSON.stringify({
          recorderEnabled: next.enabled,
          replayConfig: {
            replay: next.replay, heatmaps: next.heatmaps,
            sampleRate: next.sampleRate, masking: next.masking,
          },
        }),
      });
      setNotice(pulseT("Recording settings saved."));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not save recording settings"));
      load();
    }
  };

  const snippet = `<script defer src="${typeof window !== "undefined" ? window.location.origin : ""}/recorder.js" data-website-id="${websiteId}"></script>`;

  return (
    <>
      <ReportHeader websiteId={websiteId} title={pulseT("Replays")}
        description={pulseT("Watch recorded visits back, step by step. Field values are never recorded.")}
        range={range} setRange={setRange} filters={filters} setFilters={setFilters} />
      <LoadError error={error} onRetry={load} />
      {notice && <p className="small" role="status" style={{ marginTop: 0 }}>{notice}</p>}

      {recorder && (
        <section className="card" style={{ marginBottom: 16 }} aria-label={pulseT("Recording settings")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Recording")} </h2>
          {!recorder.enabled && (
            <p className="muted small">
               {pulseT("Recording is off for this website, so no new replays or heatmap points are being collected. Switch it on and add the recorder script to the site.")}
</p>
          )}
          <div style={{ display: "flex", gap: 20, flexWrap: "wrap", alignItems: "flex-end" }}>
            <Toggle label={pulseT("Recording on")} checked={recorder.enabled}
              onChange={(v) => saveRecorder({ ...recorder, enabled: v })} />
            <Toggle label={pulseT("Session replay")} checked={recorder.replay}
              onChange={(v) => saveRecorder({ ...recorder, replay: v })} />
            <Toggle label={pulseT("Heatmaps")} checked={recorder.heatmaps}
              onChange={(v) => saveRecorder({ ...recorder, heatmaps: v })} />
            <div className="field">
              <span className="field-label"> {pulseT("Visitors recorded")} </span>
              <CustomSelect label={pulseT("Sample rate")} value={String(recorder.sampleRate)}
                options={[
                  { value: "0.05", label: pulseT("1 in 20") },
                  { value: "0.15", label: pulseT("About 1 in 7") },
                  { value: "0.25", label: pulseT("1 in 4") },
                  { value: "0.5", label: pulseT("1 in 2") },
                  { value: "1", label: pulseT("Everyone") },
                ]}
                onChange={(v) => saveRecorder({ ...recorder, sampleRate: Number(v) })} />
            </div>
            <div className="field">
              <span className="field-label"> {pulseT("Text masking")} </span>
              <CustomSelect label={pulseT("Masking level")} value={recorder.masking}
                options={[
                  { value: "moderate", label: pulseT("Moderate") },
                  { value: "strict", label: pulseT("Strict, hide all text") },
                ]}
                onChange={(v) => saveRecorder({ ...recorder, masking: v })} />
            </div>
          </div>
          <p className="muted small" style={{ marginBottom: 6 }}>
             {pulseT("Add this after the tracker script on pages you want recorded. Inputs marked with data-pulse-mask, and every field value, stay out of the recording.")}
</p>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <code className="small" style={{
              flex: 1, minWidth: 240, overflowX: "auto", whiteSpace: "nowrap",
              background: "var(--sunken)", padding: "8px 12px", borderRadius: 10,
            }}>{snippet}</code>
            <Button variant="outline" size="sm" onClick={async () => {
              if (await copyText(snippet)) { setCopied(true); setError(""); }
              else { setCopied(false); setError(COPY_FAILED); }
            }}><Copy size={15} /> {copied ? pulseT("Copied") : pulseT("Copy")}</Button>
          </div>
        </section>
      )}

      <section className="card" aria-label={pulseT("Recorded visits")}>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end", marginBottom: 12 }}>
          <div style={{ display: "flex", gap: 6 }} role="tablist" aria-label={pulseT("Replay filter")} onKeyDown={tabListKeyDown}>
            {[["all", "All replays"], ["saved", "Saved"]].map(([value, label]) => (
              <button key={value} type="button" role="tab" aria-selected={tab === value}
                className={`btn sm ${tab === value ? "primary" : "outline"}`}
                onClick={() => { setTab(value); setPage(1); }}>{label}</button>
            ))}
          </div>
          <div className="field" style={{ flex: 1, minWidth: 200 }}>
            <label htmlFor="replay-search"> {pulseT("Search")} </label>
            <div style={{ position: "relative" }}>
              <Search size={15} style={{ position: "absolute", left: 10, top: 12, color: "var(--muted)" }} />
              <input id="replay-search" className="input" style={{ paddingLeft: 32 }}
                placeholder={pulseT("Page, place, browser or visitor")}
                value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
            </div>
          </div>
          <div className="field">
            <span className="field-label"> {pulseT("Minimum length")} </span>
            <CustomSelect label={pulseT("Minimum duration")} value={minDuration}
              options={[
                { value: "0", label: pulseT("Any length") },
                { value: "10", label: pulseT("10 seconds") },
                { value: "30", label: pulseT("30 seconds") },
                { value: "60", label: pulseT("1 minute") },
              ]}
              onChange={(v) => { setMinDuration(v); setPage(1); }} />
          </div>
        </div>
        {rows.length === 0 ? (
          <div className="empty">
            <p style={{ fontWeight: 600, color: "var(--text)" }}> {pulseT("No replays here yet")} </p>
            <p className="small">
              {tab === "saved"
                ? pulseT("Save a replay from its player and it will be listed here.")
                : search
                  ? pulseT("Nothing matches that search in this range. Try a wider date range.")
                  : pulseT("Recorded visits will appear here once the recorder script is live on the site.")}
            </p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr>
                <th> {pulseT("Started")} </th><th> {pulseT("Visitor")} </th><th> {pulseT("Pages")} </th>
                <th className="num"> {pulseT("Length")} </th><th className="num"> {pulseT("Steps")} </th><th />
              </tr></thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.visitId}>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {formatDateTime(row.startedAt, {
                        month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
                      })}
                      {row.savedName && (
                        <div className="small muted"><Bookmark size={12} /> {row.savedName}</div>
                      )}
                    </td>
                    <td>
                      <div>{row.distinctId || pulseT("Anonymous visitor")}</div>
                      <div className="small muted">
                        {[row.city, row.country].filter(Boolean).join(", ") || pulseT("Unknown place")}
                        {" · "}{[row.browser, row.device].filter(Boolean).join(", ") || pulseT("Unknown device")}
                      </div>
                    </td>
                    <td>{row.pages.join(", ") || pulseT("Unknown page")}</td>
                    <td className="num">{formatDuration(row.durationSeconds)}</td>
                    <td className="num">{formatNumber(row.eventCount)}</td>
                    <td style={{ textAlign: "right" }}>
                      <Link prefetch={false} className="btn outline sm"
                        href={`/websites/${websiteId}/replays/${row.visitId}`}>
                        <Play size={14} />  {pulseT("Watch")}
</Link>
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

type ReplayEvent = {
  t: number; type: string; path?: string; title?: string; label?: string;
  x?: number; y?: number; scrollPct?: number; width?: number; height?: number;
  elements?: { kind: string; text: string; x: number; y: number; w: number; h: number }[];
};
type ReplayDetail = {
  visitId: string; sessionId: string; startedAt: string; durationSeconds: number;
  pages: string[]; savedName: string | null;
  previousVisitId: string | null; nextVisitId: string | null;
  session: {
    browser: string | null; os: string | null; device: string | null;
    screen: string | null; country: string | null; city: string | null;
    distinctId: string | null; language: string | null;
  } | null;
  events: ReplayEvent[];
};

export function ReplayPlayerView({ websiteId, visitId }: { websiteId: string; visitId: string }) {
  const [detail, setDetail] = useState<ReplayDetail | null>(null);
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [speed, setSpeed] = useState("1");
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [notice, setNotice] = useState("");
  const timer = useRef<number | null>(null);

  const load = useCallback(async () => {
    try {
      setDetail(await api<ReplayDetail>(`/api/websites/${websiteId}/replays/${visitId}`));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load this replay"));
    }
  }, [websiteId, visitId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPosition(0); setPlaying(false); }, [visitId]);

  const durationMs = detail ? Math.max(1000, detail.durationSeconds * 1000,
    ...detail.events.map((e) => e.t)) : 1000;

  useEffect(() => {
    if (!playing) return;
    const started = Date.now();
    const from = position;
    timer.current = window.setInterval(() => {
      const next = from + (Date.now() - started) * Number(speed);
      if (next >= durationMs) { setPosition(durationMs); setPlaying(false); }
      else setPosition(next);
    }, 100);
    return () => { if (timer.current) window.clearInterval(timer.current); };
    // position is captured when playback starts on purpose
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, speed, durationMs]);

  if (error) return <div className="card empty"><p className="error-text">{error}</p>
    <Link className="btn outline" href={`/websites/${websiteId}/replays`}> {pulseT("Back to replays")} </Link></div>;
  if (!detail) return <div className="card empty"> {pulseT("Loading replay")} </div>;

  const visible = detail.events.filter((e) => e.t <= position);
  const snapshot = [...visible].reverse().find((e) => e.type === "snapshot");
  const lastAction = [...visible].reverse().find((e) => e.type !== "snapshot");
  const stageW = snapshot?.width || 1280;
  const scaleX = 100 / stageW;
  const cursor = lastAction && typeof lastAction.x === "number"
    ? { left: `${Math.min(98, lastAction.x * scaleX)}%`, top: `${Math.min(92, (lastAction.y || 0) / 14)}%` }
    : null;

  const scrub = (event: React.MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    setPosition(Math.round(ratio * durationMs));
  };

  const save = async () => {
    try {
      await api(`/api/websites/${websiteId}/replays/saved`, {
        method: "POST",
        body: JSON.stringify({ visitId, name: saveName.trim() || "Saved replay" }),
      });
      setSaveOpen(false); setNotice(pulseT("Replay saved."));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not save this replay"));
      setSaveOpen(false);
    }
  };

  const unsave = async () => {
    try {
      const saved = await api<{ id: string; visitId: string }[]>(
        `/api/websites/${websiteId}/replays/saved`);
      const mine = saved.find((s) => s.visitId === visitId);
      if (mine) await api(`/api/websites/${websiteId}/replays/saved/${mine.id}`, { method: "DELETE" });
      setNotice(pulseT("Removed from saved replays."));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not remove this saved replay"));
    }
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1> {pulseT("Replay")} </h1>
          <p>
            {formatDateTime(detail.startedAt)} · {formatDuration(detail.durationSeconds)}
            {" · "}{detail.pages.join(", ") || pulseT("Unknown page")}
            {detail.savedName ? pulseT(" · Saved as {0}", [detail.savedName]) : ""}
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {detail.previousVisitId && (
            <Link prefetch={false} className="btn outline"
              href={`/websites/${websiteId}/replays/${detail.previousVisitId}`}>
              <ChevronLeft size={16} />  {pulseT("Newer")}
</Link>
          )}
          {detail.nextVisitId && (
            <Link prefetch={false} className="btn outline"
              href={`/websites/${websiteId}/replays/${detail.nextVisitId}`}>
               {pulseT("Older")} <ChevronRight size={16} />
            </Link>
          )}
          {detail.savedName
            ? <Button variant="outline" onClick={unsave}><Trash2 size={15} />  {pulseT("Remove save")} </Button>
            : <Button variant="outline" onClick={() => setSaveOpen(true)}><Bookmark size={15} />  {pulseT("Save replay")} </Button>}
          <Link prefetch={false} className="btn outline" href={`/websites/${websiteId}/replays`}>
             {pulseT("All replays")}
</Link>
        </div>
      </div>
      {notice && <p className="small" role="status">{notice}</p>}

      <StatCells cells={[
        { label: pulseT("Length"), value: formatDuration(detail.durationSeconds) },
        { label: pulseT("Steps"), value: formatNumber(detail.events.length) },
        { label: pulseT("Pages"), value: formatNumber(detail.pages.length) },
        { label: pulseT("Device"), value: detail.session?.device || "Unknown" },
      ]} />

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 300px", gap: 16 }}
        className="replay-layout">
        <section className="card" aria-label={pulseT("Replay player")}>
          <div style={{
            position: "relative", border: "1px solid var(--border)", borderRadius: 16,
            overflow: "hidden", background: "var(--sunken)", minHeight: 420,
          }}>
            <div style={{
              display: "flex", gap: 8, alignItems: "center", padding: "10px 14px",
              borderBottom: "1px solid var(--border)", background: "var(--surface)",
            }}>
              <span style={{ width: 10, height: 10, borderRadius: 5, background: "#fca5a5" }} />
              <span style={{ width: 10, height: 10, borderRadius: 5, background: "#fde047" }} />
              <span style={{ width: 10, height: 10, borderRadius: 5, background: "#86efac" }} />
              <span className="muted small" style={{
                flex: 1, textAlign: "center", overflow: "hidden",
                textOverflow: "ellipsis", whiteSpace: "nowrap",
              }}>{snapshot?.title || snapshot?.path || pulseT("Recorded page")}</span>
            </div>
            <div style={{ position: "relative", height: 460, overflow: "hidden", background: "var(--surface)" }}>
              {(snapshot?.elements || []).map((el, i) => (
                <div key={i} style={{
                  position: "absolute",
                  left: `${Math.min(92, el.x * scaleX)}%`,
                  top: Math.min(400, el.y / 1.9),
                  width: `${Math.min(88, el.w * scaleX)}%`,
                  minHeight: Math.max(30, el.h / 1.6),
                  borderRadius: 10, padding: "7px 12px",
                  border: el.kind === "input" ? "1px solid var(--border-strong)" : "1px solid transparent",
                  background: el.kind === "button" ? "var(--primary)"
                    : el.kind === "heading" ? "transparent" : "var(--sunken)",
                  color: el.kind === "button" ? "#fff" : "var(--text)",
                  fontWeight: el.kind === "heading" ? 700 : 500,
                  fontSize: el.kind === "heading" ? 20 : 14,
                  overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                }}>{el.text}</div>
              ))}
              {!snapshot && (
                <div className="empty" style={{ paddingTop: 120 }}>
                   {pulseT("Press play to watch this visit.")}
</div>
              )}
              {cursor && (
                <span aria-hidden style={{
                  position: "absolute", left: cursor.left, top: cursor.top,
                  width: 18, height: 18, borderRadius: 9,
                  background: "color-mix(in srgb, var(--chart-primary) 35%, transparent)", border: "2px solid var(--primary)",
                  transition: "left .25s, top .25s", pointerEvents: "none",
                }} />
              )}
              {lastAction && (
                <span className="small" style={{
                  position: "absolute", left: 14, bottom: 12, background: "var(--surface)",
                  border: "1px solid var(--border)", borderRadius: 999, padding: "4px 12px",
                }}>
                  {lastAction.type === "click" ? pulseT("Clicked {0}", [lastAction.label || "the page"])
                    : lastAction.type === "input" ? pulseT("Typed in {0} (value hidden)", [lastAction.label || "a field"])
                    : lastAction.type === "scroll" ? pulseT("Scrolled to {0}% of the page", [lastAction.scrollPct ?? 0])
                    : lastAction.type}
                </span>
              )}
            </div>
          </div>

          <div style={{ marginTop: 16 }}>
            <div role="slider" aria-label={pulseT("Replay position")} aria-valuemin={0}
              aria-valuemax={Math.round(durationMs / 1000)}
              aria-valuenow={Math.round(position / 1000)} tabIndex={0}
              onClick={scrub}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight") setPosition(Math.min(durationMs, position + 5000));
                if (e.key === "ArrowLeft") setPosition(Math.max(0, position - 5000));
              }}
              style={{
                height: 14, borderRadius: 7, background: "var(--sunken)",
                cursor: "pointer", position: "relative",
              }}>
              <div style={{
                width: `${(position / durationMs) * 100}%`, height: "100%",
                borderRadius: 7, background: "var(--primary)",
              }} />
              {detail.events.map((e, i) => (
                <span key={i} aria-hidden style={{
                  position: "absolute", left: `${(e.t / durationMs) * 100}%`, top: 3,
                  width: 3, height: 8, borderRadius: 2, background: "var(--surface)",
                  opacity: 0.8,
                }} />
              ))}
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 12, flexWrap: "wrap" }}>
              <Button variant="primary" onClick={() => {
                if (position >= durationMs) setPosition(0);
                setPlaying(!playing);
              }}>
                {playing ? <Pause size={16} /> : <Play size={16} />}
                {playing ? pulseT("Pause") : position >= durationMs ? pulseT("Watch again") : pulseT("Play")}
              </Button>
              <Button variant="outline" size="sm" aria-label={pulseT("Back 10 seconds")}
                onClick={() => setPosition(Math.max(0, position - 10000))}>
                <RotateCcw size={15} />  {pulseT("10s")}
</Button>
              <Button variant="outline" size="sm" aria-label={pulseT("Forward 10 seconds")}
                onClick={() => setPosition(Math.min(durationMs, position + 10000))}>
                 {pulseT("10s")} <RotateCw size={15} />
              </Button>
              <CustomSelect label={pulseT("Playback speed")} value={speed} onChange={setSpeed}
                options={[
                  { value: "0.5", label: pulseT("0.5x speed") },
                  { value: "1", label: pulseT("1x speed") },
                  { value: "2", label: pulseT("2x speed") },
                  { value: "4", label: pulseT("4x speed") },
                ]} />
              <span className="muted small">
                {formatDuration(position / 1000)} of {formatDuration(durationMs / 1000)}
              </span>
            </div>
          </div>
        </section>

        <aside>
          <section className="card" style={{ marginBottom: 16 }} aria-label={pulseT("Visitor")}>
            <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Visitor")} </h2>
            <dl className="kv-grid" style={{ gridTemplateColumns: "1fr" }}>
              <div><dt> {pulseT("Distinct ID")} </dt><dd>{detail.session?.distinctId || pulseT("Anonymous")}</dd></div>
              <div><dt> {pulseT("Place")} </dt><dd>{[detail.session?.city, detail.session?.country].filter(Boolean).join(", ") || pulseT("Unknown")}</dd></div>
              <div><dt> {pulseT("Browser")} </dt><dd>{[detail.session?.browser, detail.session?.os].filter(Boolean).join(", ") || pulseT("Unknown")}</dd></div>
              <div><dt> {pulseT("Screen")} </dt><dd>{detail.session?.screen || pulseT("Unknown")}</dd></div>
            </dl>
            <Link prefetch={false} className="btn outline sm"
              href={`/websites/${websiteId}/sessions/${detail.sessionId}`}>
               {pulseT("Visitor profile")}
</Link>
          </section>
          <section className="card" aria-label={pulseT("Replay steps")}>
            <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Steps")} </h2>
            <div style={{ display: "grid", gap: 4, maxHeight: 420, overflowY: "auto" }}>
              {detail.events.map((event, i) => (
                <button key={i} type="button" className="btn quiet sm" title={event.label || event.path || event.type}
                  style={{
                    justifyContent: "flex-start", textAlign: "left",
                    background: event.t <= position ? "var(--sunken)" : undefined,
                  }}
                  onClick={() => setPosition(event.t)}>
                  <span className="muted">{formatDuration(event.t / 1000)}</span>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {event.type === "snapshot" ? pulseT("Opened {0}", [event.path || "a page"])
                      : event.type === "click" ? pulseT("Clicked {0}", [event.label || "the page"])
                      : event.type === "input" ? pulseT("Typed in {0}", [event.label || "a field"])
                      : event.type === "scroll" ? pulseT("Scrolled to {0}%", [event.scrollPct ?? 0])
                      : event.type}
                  </span>
                </button>
              ))}
            </div>
          </section>
        </aside>
      </div>
      <style>{`@media (max-width: 900px){.replay-layout{grid-template-columns:1fr !important}}`}</style>

      {saveOpen && (
        <Dialog title={pulseT("Save this replay")}
          description={pulseT("Saved replays stay listed under the Saved tab.")}
          onClose={() => setSaveOpen(false)}>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="save-replay-name"> {pulseT("Name")} </label>
            <input id="save-replay-name" className="input" value={saveName}
              placeholder={pulseT("Checkout with coupon")}
              onChange={(e) => setSaveName(e.target.value)} />
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <Button variant="primary" onClick={save}> {pulseT("Save replay")} </Button>
            <Button variant="outline" onClick={() => setSaveOpen(false)}> {pulseT("Cancel")} </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
