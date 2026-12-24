"use client";
import { translate as pulseT, getStoredLocale } from "../i18n";
import { copyText, COPY_FAILED, tabListKeyDown } from "./pulse-shared";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, ExternalLink, LayoutGrid, List, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { Button, CustomSelect, DateRangePicker, Dialog, MetricList, presetRange } from "@pulse/ui";
import { api, formatNumber, Team, TrackedLink, TrackedPixel, shareBasePath } from "@/lib/api";
import { rangeQuery } from "@/lib/filters";
import TrafficChart, { SeriesPoint, Sparkline } from "@/components/TrafficChart";
import { ShareButton, ShareManager } from "@/components/Shares";

export type TrackedKind = "link" | "pixel";
type Row = TrackedLink & Partial<TrackedPixel>;
type Charts = Record<string, { visitors: number; views: number; series: number[] }>;

const copyFor = (kind: TrackedKind) => kind === "link"
  ? {
      plural: "links", title: pulseT("Links"), singular: "link", views: "Clicks",
      intro: "Tracked short links. Every click is counted, then the visitor lands on the destination.",
      add: "Add link", empty: pulseT("No links yet."),
    }
  : {
      plural: "pixels", title: pulseT("Pixels"), singular: "pixel", views: "Loads",
      intro: "Tracking pixels for email and other surfaces. Every load is counted.",
      add: "Add pixel", empty: pulseT("No pixels yet."),
    };

export function trackedUrl(kind: TrackedKind, slug: string) {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return `${origin}/${kind === "link" ? "q" : "p"}/${slug}`;
}

export function TrackedListPage({ kind }: { kind: TrackedKind }) {
  const text = copyFor(kind);
  const [rows, setRows] = useState<Row[]>([]);
  const [charts, setCharts] = useState<Charts>({});
  const [teams, setTeams] = useState<Team[]>([]);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("name");
  const [view, setView] = useState("cards");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [slug, setSlug] = useState("");
  const [teamId, setTeamId] = useState("personal");
  const [created, setCreated] = useState<Row | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const [list, chartData, teamList] = await Promise.all([
        api<Row[]>(`/api/${text.plural}`),
        api<Charts>(`/api/${text.plural}/charts`),
        api<Team[]>("/api/teams"),
      ]);
      setRows(list); setCharts(chartData); setTeams(teamList); setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load {0}", [text.plural]));
    } finally {
      setLoading(false);
    }
  }, [text.plural]);

  useEffect(() => { load(); }, [load]);

  const visible = useMemo(() => {
    const filtered = rows.filter((row) =>
      `${row.name} ${row.slug} ${row.url || ""}`.toLowerCase().includes(search.toLowerCase()));
    return [...filtered].sort((a, b) => {
      if (sort === "visitors") return (charts[b.id]?.visitors || 0) - (charts[a.id]?.visitors || 0);
      if (sort === "created") return b.createdAt.localeCompare(a.createdAt);
      return a.name.localeCompare(b.name);
    });
  }, [rows, charts, search, sort]);

  const create = async () => {
    setError("");
    try {
      const row = await api<Row>(`/api/${text.plural}`, {
        method: "POST",
        body: JSON.stringify({
          name,
          ...(kind === "link" ? { url } : {}),
          ...(slug ? { slug } : {}),
          ...(teamId !== "personal" ? { teamId } : {}),
        }),
      });
      setCreated(row);
      setName(""); setUrl(""); setSlug("");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not create the {0}", [text.singular]));
    }
  };

  const remove = async (row: Row) => {
    setError("");
    try {
      await api(`/api/${text.plural}/${row.id}`, { method: "DELETE" });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not delete the {0}", [text.singular]));
    }
  };

  const teamName = (row: Row) => row.teamId
    ? teams.find((t) => t.id === row.teamId)?.name || "Team"
    : "Personal";

  return (
    <>
      <div className="page-header">
        <div>
          <h1>{pulseT(text.title)}</h1>
          <p>{text.intro}</p>
        </div>
        <Button variant="primary" onClick={() => { setCreated(null); setAddOpen(true); }}>
          <Plus size={16} /> {text.add}
        </Button>
      </div>

      <div className="toolbar">
        <div className="grow" style={{ position: "relative" }}>
          <Search size={16} style={{ position: "absolute", left: 12, top: 11, color: "var(--muted)" }} />
          <input className="input" style={{ paddingLeft: 36 }} placeholder={`Search ${text.plural}`}
            value={search} onChange={(e) => setSearch(e.target.value)} aria-label={`Search ${text.plural}`} />
        </div>
        <CustomSelect label={`Sort ${text.plural}`} value={sort} onChange={setSort} options={[
          { value: "name", label: pulseT("Sort by name") },
          { value: "visitors", label: pulseT("Sort by visitors") },
          { value: "created", label: pulseT("Sort by newest") },
        ]} />
        <Button variant={view === "cards" ? "outline" : "quiet"} size="sm" onClick={() => setView("cards")} aria-label={pulseT("Card view")}>
          <LayoutGrid size={16} />
        </Button>
        <Button variant={view === "table" ? "outline" : "quiet"} size="sm" onClick={() => setView("table")} aria-label={pulseT("Table view")}>
          <List size={16} />
        </Button>
      </div>

      {error && <p className="error-text" role="alert">{error}</p>}
      {loading ? (
        <div className="card empty"> {pulseT("Loading")} {text.plural}</div>
      ) : !visible.length ? (
        <div className="card empty">
          {search ? <p> {pulseT("No")} {text.plural}  {pulseT("match your search.")} </p> : (<>
            <p>{text.empty}</p>
            <Button variant="primary" onClick={() => setAddOpen(true)}><Plus size={16} /> {text.add}</Button>
          </>)}
        </div>
      ) : view === "cards" ? (
        <div className="grid-2">
          {visible.map((row) => (
            <div key={row.id} className="card site-card">
              <div style={{ display: "flex", justifyContent: "space-between", gap: 16 }}>
                <Link prefetch={false} href={`/${text.plural}/${row.id}`} style={{ minWidth: 0 }}>
                  <strong style={{ display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{row.name}</strong>
                  <span className="muted small">
                    /{kind === "link" ? "q" : "p"}/{row.slug} · {teamName(row)}
                    {row.url ? ` · ${row.url}` : ""}
                  </span>
                </Link>
                <span style={{ display: "flex", gap: 4 }}>
                  <Link prefetch={false} className="btn quiet sm" href={`/${text.plural}/${row.id}/edit`} aria-label={`Edit ${row.name}`}>
                    <Pencil size={14} />
                  </Link>
                  <Button variant="quiet" size="sm" onClick={() => remove(row)} aria-label={`Delete ${row.name}`}>
                    <Trash2 size={14} />
                  </Button>
                </span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginTop: 14 }}>
                <span>
                  <span className="stat-value">{formatNumber(charts[row.id]?.visitors || 0)}</span>
                  <span className="muted small" style={{ display: "block" }}>
                     {pulseT("visitors ·")} {formatNumber(charts[row.id]?.views || 0)} {text.views.toLowerCase()} {pulseT(", last 30 days")}
</span>
                </span>
                <Sparkline values={charts[row.id]?.series || []} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="card table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th> {pulseT("Name")} </th><th>{kind === "link" ? pulseT("Short link") : pulseT("Pixel URL")}</th>
                {kind === "link" && <th> {pulseT("Destination")} </th>}
                <th> {pulseT("Owner")} </th><th className="num"> {pulseT("Visitors")} </th><th className="num">{text.views}</th><th> {pulseT("Created")} </th><th />
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.id}>
                  <td><Link prefetch={false} href={`/${text.plural}/${row.id}`}><strong>{row.name}</strong></Link></td>
                  <td className="muted">/{kind === "link" ? "q" : "p"}/{row.slug}</td>
                  {kind === "link" && <td className="muted">{row.url}</td>}
                  <td className="muted">{teamName(row)}</td>
                  <td className="num">{formatNumber(charts[row.id]?.visitors || 0)}</td>
                  <td className="num">{formatNumber(charts[row.id]?.views || 0)}</td>
                  <td className="muted">{new Date(row.createdAt).toLocaleDateString(getStoredLocale())}</td>
                  <td>
                    <Link prefetch={false} className="btn quiet sm" href={`/${text.plural}/${row.id}/edit`} aria-label={`Edit ${row.name}`}>
                      <Pencil size={14} />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {addOpen && (
        <Dialog title={text.add} onClose={() => setAddOpen(false)}>
          {created ? (
            <div>
              <p> {pulseT("Your")} {text.singular}  {pulseT("is ready.")} {kind === "link"
                ? pulseT("Share this short link anywhere.")
                : pulseT("Place this image URL where you want loads counted.")}</p>
              <div className="field" style={{ marginBottom: 12 }}>
                <label htmlFor="created-url">{kind === "link" ? pulseT("Short link") : pulseT("Pixel URL")}</label>
                <input id="created-url" className="input" readOnly value={trackedUrl(kind, created.slug)} />
              </div>
              {kind === "pixel" && (
                <div className="field" style={{ marginBottom: 12 }}>
                  <label htmlFor="created-snippet"> {pulseT("Image tag")} </label>
                  <input id="created-snippet" className="input" readOnly
                    value={`<img src="${trackedUrl(kind, created.slug)}" alt="" width="1" height="1" />`} />
                </div>
              )}
              <div style={{ display: "flex", gap: 8 }}>
                <Button variant="primary" onClick={async () => {
                  if (await copyText(trackedUrl(kind, created.slug))) { setCopied(true); setError(""); }
                  else { setCopied(false); setError(COPY_FAILED); }
                }}>
                  {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? pulseT("Copied") : pulseT("Copy")}
                </Button>
                <Button variant="outline" onClick={() => setAddOpen(false)}> {pulseT("Done")} </Button>
              </div>
            </div>
          ) : (
            <div>
              <div className="field" style={{ marginBottom: 12 }}>
                <label htmlFor="tracked-name"> {pulseT("Name")} </label>
                <input id="tracked-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              {kind === "link" && (
                <div className="field" style={{ marginBottom: 12 }}>
                  <label htmlFor="tracked-url"> {pulseT("Destination URL")} </label>
                  <input id="tracked-url" className="input" value={url} placeholder="https://example.com/page"
                    onChange={(e) => setUrl(e.target.value)} />
                </div>
              )}
              <div className="field" style={{ marginBottom: 12 }}>
                <label htmlFor="tracked-slug"> {pulseT("Slug (optional)")} </label>
                <input id="tracked-slug" className="input" value={slug} placeholder={pulseT("Leave blank to generate one")}
                  onChange={(e) => setSlug(e.target.value)} />
              </div>
              {teams.length > 0 && (
                <div className="field" style={{ marginBottom: 16 }}>
                  <span className="field-label"> {pulseT("Owner")} </span>
                  <CustomSelect label={pulseT("Owner")} value={teamId} onChange={setTeamId} options={[
                    { value: "personal", label: pulseT("Personal") },
                    ...teams.map((team) => ({ value: team.id, label: team.name })),
                  ]} />
                </div>
              )}
              <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                <Button variant="outline" onClick={() => setAddOpen(false)}> {pulseT("Cancel")} </Button>
                <Button variant="primary" onClick={create}>{text.add}</Button>
              </div>
            </div>
          )}
        </Dialog>
      )}
    </>
  );
}

type Analytics = {
  stats: Record<string, { value: number; prev: number }>;
  series: SeriesPoint[];
  metrics: Record<string, { x: string; y: number }[]>;
};

const PANELS: { title: string; tabs: { type: string; label: string }[] }[] = [
  { title: "Sources", tabs: [
    { type: "referrer", label: "Referrers" },
    { type: "utmSource", label: "Campaign source" },
    { type: "utmCampaign", label: "Campaigns" },
  ] },
  { title: "Environment", tabs: [
    { type: "browser", label: "Browsers" },
    { type: "device", label: "Devices" },
    { type: "os", label: "Systems" },
  ] },
  { title: "Location", tabs: [
    { type: "country", label: "Countries" },
    { type: "region", label: "Regions" },
    { type: "city", label: "Cities" },
    { type: "language", label: "Languages" },
  ] },
];

export function TrackedDetail({ kind, id, shareToken, entity }: {
  kind: TrackedKind; id: string; shareToken?: string;
  entity?: { name: string; url?: string; slug?: string };
}) {
  const text = copyFor(kind);
  const [row, setRow] = useState<Row | null>(entity ? { id, name: entity.name, url: entity.url || "", slug: entity.slug || "", userId: null, teamId: null, createdAt: "" } : null);
  const [range, setRange] = useState(() => presetRange("30d"));
  const [data, setData] = useState<Analytics | null>(null);
  const [tabs, setTabs] = useState<Record<string, string>>(
    Object.fromEntries(PANELS.map((p) => [p.title, p.tabs[0].type])),
  );
  const [error, setError] = useState("");
  const headers = shareToken ? { "x-pulse-share-token": shareToken } : undefined;

  const load = useCallback(async () => {
    try {
      const idParam = kind === "link" ? "linkId" : "pixelId";
      const [detail, analytics] = await Promise.all([
        entity ? Promise.resolve(null) : api<Row>(`/api/${text.plural}/${id}`, { headers }),
        api<Analytics>(`/api/${text.plural}/charts?${idParam}=${id}&${rangeQuery(range)}`, { headers }),
      ]);
      if (detail) setRow(detail);
      setData(analytics);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load this {0}", [text.singular]));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, kind, range, shareToken]);

  useEffect(() => { load(); }, [load]);

  const statCell = (label: string, stat?: { value: number; prev: number }) => {
    const pct = stat?.prev ? Math.round(((stat.value - stat.prev) / stat.prev) * 100) : null;
    return (
      <div className="metric-cell" key={label}>
        <div className="eyebrow">{label}</div>
        <div className="stat-value">{formatNumber(stat?.value || 0)}</div>
        {pct === null
          ? <span className="muted small"> {pulseT("No previous data")} </span>
          : <span className={`change ${pct >= 0 ? "up" : "down"}`}>{pct >= 0 ? "▲" : "▼"} {Math.abs(pct)} {pulseT("% vs previous")} </span>}
      </div>
    );
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1>{row ? row.name : text.title.slice(0, -1)}</h1>
          <p>
            {row?.slug ? `/${kind === "link" ? "q" : "p"}/${row.slug}` : ""}
            {row?.url ? pulseT(" · goes to {0}", [row.url]) : ""}
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <DateRangePicker value={range} onChange={setRange} />
          {!shareToken && row && (
            <>
              {!shareBasePath() && <ShareButton endpoint={`/api/${text.plural}/${id}`} entityName={row.name} />}
              {kind === "link" && row.url && (
                <a className="btn outline" href={row.url} target="_blank" rel="noreferrer">
                  <ExternalLink size={16} />  {pulseT("Destination")}
</a>
              )}
              <Link prefetch={false} className="btn outline" href={`/${text.plural}/${id}/edit`}>
                <Pencil size={16} />  {pulseT("Edit")}
</Link>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="card empty">
          <p className="error-text">{error}</p>
          <Button variant="outline" onClick={load}> {pulseT("Try again")} </Button>
        </div>
      )}

      {data && (
        <>
          <section className="metrics-bar" style={{ "--stat-cols": 3 } as React.CSSProperties} aria-label={pulseT("Headline stats")}>
            {statCell("Visitors", data.stats.visitors)}
            {statCell("Visits", data.stats.visits)}
            {statCell(text.views, data.stats.views)}
          </section>
          <section className="card" style={{ marginBottom: 16 }}>
            <h2 style={{ fontSize: 16, marginTop: 0 }}>{text.views}  {pulseT("and visitors")} </h2>
            <TrafficChart data={data.series} viewsLabel={text.views} />
          </section>
          <div className="grid-3">
            {PANELS.map((panel) => (
              <section key={panel.title} className="card">
                <div className="tabs" role="tablist" aria-label={panel.title} onKeyDown={tabListKeyDown}>
                  {panel.tabs.map((tab) => (
                    <button key={tab.type} type="button" role="tab"
                      aria-selected={tabs[panel.title] === tab.type}
                      className={`tab ${tabs[panel.title] === tab.type ? "active" : ""}`}
                      onClick={() => setTabs({ ...tabs, [panel.title]: tab.type })}>
                      {pulseT(tab.label)}
                    </button>
                  ))}
                </div>
                <div style={{ paddingTop: 12 }}>
                  <MetricList rows={(data.metrics[tabs[panel.title]] || []).map((r) => ({ label: r.x, value: r.y }))} />
                </div>
              </section>
            ))}
          </div>
        </>
      )}
    </>
  );
}

export function TrackedEditPage({ kind, id }: { kind: TrackedKind; id: string }) {
  const text = copyFor(kind);
  const router = useRouter();
  const [row, setRow] = useState<Row | null>(null);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [slug, setSlug] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    api<Row>(`/api/${text.plural}/${id}`).then((detail) => {
      setRow(detail); setName(detail.name); setUrl(detail.url || ""); setSlug(detail.slug);
    }).catch((err) => setError(err instanceof Error ? err.message : pulseT("Could not load")));
  }, [id, text.plural]);

  const save = async () => {
    setError(""); setSaved(false);
    try {
      const updated = await api<Row>(`/api/${text.plural}/${id}`, {
        method: "POST",
        body: JSON.stringify({ name, slug, ...(kind === "link" ? { url } : {}) }),
      });
      setRow(updated); setSlug(updated.slug); setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not save"));
    }
  };

  const remove = async () => {
    try {
      await api(`/api/${text.plural}/${id}`, { method: "DELETE" });
      router.push(`/${text.plural}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not delete"));
    }
  };

  if (!row && !error) return <div className="card empty" style={{ marginTop: 24 }}> {pulseT("Loading")} </div>;

  return (
    <>
      <div className="page-header">
        <div>
          <h1> {pulseT("Edit")} {text.singular}</h1>
          <p>{row?.name}</p>
        </div>
        <Link prefetch={false} className="btn outline" href={`/${text.plural}/${id}`}> {pulseT("View analytics")} </Link>
      </div>
      {error && <p className="error-text" role="alert">{error}</p>}
      {saved && <p className="small" style={{ color: "var(--success-text)" }}> {pulseT("Saved.")} </p>}
      <div className="grid-2">
        <section className="card">
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Details")} </h2>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="edit-name"> {pulseT("Name")} </label>
            <input id="edit-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          {kind === "link" && (
            <div className="field" style={{ marginBottom: 12 }}>
              <label htmlFor="edit-url"> {pulseT("Destination URL")} </label>
              <input id="edit-url" className="input" value={url} onChange={(e) => setUrl(e.target.value)} />
            </div>
          )}
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="edit-slug"> {pulseT("Slug")} </label>
            <input id="edit-slug" className="input" value={slug} onChange={(e) => setSlug(e.target.value)} />
            <p className="muted small">
              {kind === "link" ? pulseT("Short link") : pulseT("Pixel URL")}: {trackedUrl(kind, slug || row?.slug || "")}
            </p>
          </div>
          {kind === "pixel" && (
            <div className="field" style={{ marginBottom: 12 }}>
              <label htmlFor="pixel-snippet"> {pulseT("Image tag")} </label>
              <input id="pixel-snippet" className="input" readOnly
                value={`<img src="${trackedUrl(kind, row?.slug || "")}" alt="" width="1" height="1" />`} />
            </div>
          )}
          <Button variant="primary" onClick={save}> {pulseT("Save changes")} </Button>
          <div style={{ borderTop: "1px solid var(--border)", marginTop: 20, paddingTop: 16 }}>
            <Button variant="danger" onClick={() => setConfirmDelete(true)}>
              <Trash2 size={16} />  {pulseT("Delete")} {text.singular}
            </Button>
          </div>
        </section>
        <section className="card">
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Share links")} </h2>
          <ShareManager endpoint={`/api/${text.plural}/${id}`} entityName={row?.name || text.singular} />
        </section>
      </div>
      {confirmDelete && (
        <Dialog title={`Delete this ${text.singular}?`}
          description={kind === "link"
            ? "The short link will stop redirecting. Past clicks stay in the database."
            : "The pixel URL will stop counting loads. Past loads stay in the database."}
          onClose={() => setConfirmDelete(false)}>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button variant="outline" onClick={() => setConfirmDelete(false)}> {pulseT("Cancel")} </Button>
            <Button variant="danger" onClick={remove}> {pulseT("Delete")} </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
