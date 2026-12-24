"use client";
import { translate as pulseT } from "../../../i18n";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { LayoutGrid, List, Plus, Search } from "lucide-react";
import { Button, CustomSelect, Dialog } from "@pulse/ui";
import { api, formatNumber, Team, Website } from "@/lib/api";
import { Sparkline } from "@/components/TrafficChart";
import { PinnedSitesBar, sortPinnedFirst, usePinnedSites } from "@/components/PinnedSites";
import { copyText, COPY_FAILED } from "@/components/pulse-shared";

type ChartData = Record<string, { visitors: number; pageviews: number; series: number[] }>;

export default function WebsitesPage() {
  const [websites, setWebsites] = useState<Website[]>([]);
  const [charts, setCharts] = useState<ChartData>({});
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("name");
  const [view, setView] = useState("cards");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [created, setCreated] = useState<Website | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [teamId, setTeamId] = useState("personal");
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const [sites, chartData, teamList] = await Promise.all([
        api<Website[]>("/api/websites"),
        api<ChartData>("/api/websites/charts"),
        api<Team[]>("/api/teams"),
      ]);
      setWebsites(sites);
      setCharts(chartData);
      setTeams(teamList);
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load websites"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const { pinned } = usePinnedSites();
  const visible = useMemo(() => {
    const filtered = websites.filter((site) =>
      `${site.name} ${site.domain || ""}`.toLowerCase().includes(search.toLowerCase()));
    return sortPinnedFirst([...filtered].sort((a, b) => {
      if (sort === "visitors") return (charts[b.id]?.visitors || 0) - (charts[a.id]?.visitors || 0);
      if (sort === "created") return b.createdAt.localeCompare(a.createdAt);
      return a.name.localeCompare(b.name);
    }), pinned);
  }, [websites, charts, search, sort, pinned]);

  const create = async () => {
    setError("");
    try {
      const site = await api<Website>("/api/websites", {
        method: "POST", body: JSON.stringify({ name, domain, ...(teamId !== "personal" ? { teamId } : {}) }),
      });
      setCreated(site);
      setName(""); setDomain("");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not create website"));
    }
  };

  const snippet = created
    ? `<script defer src="${typeof window !== "undefined" ? window.location.origin : ""}/script.js" data-website-id="${created.id}"></script>`
    : "";

  return (
    <>
      <div className="page-header">
        <div>
          <h1> {pulseT("Websites")} </h1>
          <p> {pulseT("Traffic for every site you track, over the last 30 days.")} </p>
        </div>
        <Button variant="primary" onClick={() => { setCreated(null); setAddOpen(true); }}>
          <Plus size={16} />  {pulseT("Add website")}
</Button>
      </div>

      <PinnedSitesBar websites={websites} />
      <div className="toolbar">
        <div className="grow" style={{ position: "relative" }}>
          <Search size={16} style={{ position: "absolute", left: 12, top: 11, color: "var(--muted)" }} />
          <input className="input" style={{ paddingLeft: 36 }} placeholder={pulseT("Search websites")}
            value={search} onChange={(e) => setSearch(e.target.value)} aria-label={pulseT("Search websites")} />
        </div>
        <CustomSelect label={pulseT("Sort websites")} value={sort} onChange={setSort} options={[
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
        <div className="card empty"> {pulseT("Loading websites")} </div>
      ) : !visible.length ? (
        <div className="card empty">
          <p> {pulseT("No websites yet.")} </p>
          <Button variant="primary" onClick={() => setAddOpen(true)}><Plus size={16} />  {pulseT("Add your first website")} </Button>
        </div>
      ) : view === "cards" ? (
        <div className="grid-2">
          {visible.map((site) => (
            <Link prefetch={false} key={site.id} href={`/websites/${site.id}`} className="card site-card">
              <div style={{ display: "flex", justifyContent: "space-between", gap: 16 }}>
                <div style={{ display: "flex", gap: 12, minWidth: 0 }}>
                  <span aria-hidden style={{
                    width: 36, height: 36, borderRadius: 10, flex: "none", display: "inline-flex",
                    alignItems: "center", justifyContent: "center", fontWeight: 700,
                    background: "var(--primary-soft)", color: "var(--primary)",
                  }}>{site.name.charAt(0).toUpperCase()}</span>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: "block", fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{site.name}</span>
                    <span className="muted small">{site.domain || pulseT("No domain set")}</span>
                  </span>
                </div>
                <Sparkline values={charts[site.id]?.series || []} />
              </div>
              <div className="mini-stats">
                <span><span className="stat-value" style={{ fontSize: 20 }}>{formatNumber(charts[site.id]?.visitors || 0)}</span><br /><span className="eyebrow"> {pulseT("Visitors")} </span></span>
                <span><span className="stat-value" style={{ fontSize: 20 }}>{formatNumber(charts[site.id]?.pageviews || 0)}</span><br /><span className="eyebrow"> {pulseT("Pageviews")} </span></span>
                <span className="muted small" style={{ alignSelf: "end" }}> {pulseT("Last 30 days")} </span>
                <span className="muted small" style={{ alignSelf: "end", textAlign: "right" }}> {pulseT("View report")} </span>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <div className="card" style={{ padding: 8, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 520 }}>
            <thead>
              <tr style={{ textAlign: "left", fontSize: 13 }}>
                <th style={{ padding: "8px 10px", borderBottom: "2px solid var(--border)" }}> {pulseT("Website")} </th>
                <th style={{ padding: "8px 10px", borderBottom: "2px solid var(--border)" }}> {pulseT("Domain")} </th>
                <th style={{ padding: "8px 10px", borderBottom: "2px solid var(--border)", textAlign: "right" }}> {pulseT("Visitors")} </th>
                <th style={{ padding: "8px 10px", borderBottom: "2px solid var(--border)", textAlign: "right" }}> {pulseT("Pageviews")} </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((site) => (
                <tr key={site.id}>
                  <td style={{ padding: "8px 10px", borderBottom: "1px solid var(--border)", fontWeight: 600 }}>
                    <Link prefetch={false} href={`/websites/${site.id}`}>{site.name}</Link>
                  </td>
                  <td style={{ padding: "8px 10px", borderBottom: "1px solid var(--border)" }} className="muted">{site.domain || ""}</td>
                  <td style={{ padding: "8px 10px", borderBottom: "1px solid var(--border)", textAlign: "right" }}>{formatNumber(charts[site.id]?.visitors || 0)}</td>
                  <td style={{ padding: "8px 10px", borderBottom: "1px solid var(--border)", textAlign: "right" }}>{formatNumber(charts[site.id]?.pageviews || 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {addOpen && (
        <Dialog title={created ? "Add the tracking script" : "Add website"}
          description={created ? "Paste this into the head of your site. Pageviews will start arriving right away." : "Give the site a name and its domain."}
          onClose={() => setAddOpen(false)}>
          {created ? (
            <>
              <pre style={{
                background: "var(--sunken)", borderRadius: 12, padding: 14, overflowX: "auto",
                fontSize: 12, whiteSpace: "pre-wrap", wordBreak: "break-all",
              }}>{snippet}</pre>
              {error && <p className="error-text" role="alert">{error}</p>}
              <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                <Button variant="outline" onClick={async () => {
                  if (await copyText(snippet)) { setCopied(true); setError(""); }
                  else { setCopied(false); setError(COPY_FAILED); }
                }}>{copied ? pulseT("Copied") : pulseT("Copy snippet")}</Button>
                <Link prefetch={false} className="btn primary" href={`/websites/${created.id}`}> {pulseT("Open report")} </Link>
              </div>
            </>
          ) : (
            <>
              <div className="field" style={{ marginBottom: 12 }}>
                <label htmlFor="site-name"> {pulseT("Name")} </label>
                <input id="site-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={pulseT("My website")} />
              </div>
              <div className="field" style={{ marginBottom: 12 }}>
                <label htmlFor="site-domain"> {pulseT("Domain")} </label>
                <input id="site-domain" className="input" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder={pulseT("example.com")} />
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
                <Button variant="primary" disabled={!name.trim()} onClick={create}> {pulseT("Save website")} </Button>
              </div>
            </>
          )}
        </Dialog>
      )}
    </>
  );
}
