"use client";
import { translate as pulseT, translateOptions as pulseOptions } from "../../i18n";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Copy, Link2, Trash2, TriangleAlert } from "lucide-react";
import { Button, CustomSelect, Dialog, MetricList } from "@pulse/ui";
import { api, formatNumber } from "@/lib/api";
import { StatCells } from "@/components/AnalyticsControls";
import { LoadError } from "@/components/Reports";
import { copyText, fmtDate, Notice, PageHead, PeriodPicker } from "@/components/pulse-shared";

// Broken pages, the campaign link builder and the side by side website
// comparison.

type BrokenPage = {
  path: string; views: number; visitors: number; confirmed: number;
  sharePct: number; firstSeen: string; lastSeen: string;
  referrers: { referrer: string; views: number }[];
};

export function BrokenPagesView({ websiteId }: { websiteId: string }) {
  const [days, setDays] = useState("30");
  const [data, setData] = useState<{
    totalPageviews: number; brokenViews: number; brokenSharePct: number;
    pages: BrokenPage[];
  } | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setData(await api(`/api/pulse/websites/${websiteId}/broken-pages?days=${days}`));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load broken pages"));
    }
  }, [websiteId, days]);
  useEffect(() => { load(); }, [load]);
  return (
    <>
      <PageHead title={pulseT("Broken pages")}
        description={pulseT("Pages visitors reached that look like a not-found page, with where they came from. A page is listed when the tracker reported an error status, or when the path or title looks like a 404.")}
        actions={<PeriodPicker value={days} onChange={setDays} />} />
      <LoadError error={error} onRetry={load} />
      {!data && !error && <div className="card empty"> {pulseT("Checking for broken pages")} </div>}
      {data && (
        <>
          <StatCells cells={[
            { label: pulseT("Broken pageviews"), value: formatNumber(data.brokenViews) },
            { label: pulseT("Share of pageviews"), value: `${data.brokenSharePct}%` },
            { label: pulseT("Broken paths"), value: formatNumber(data.pages.length) },
            { label: pulseT("Pageviews checked"), value: formatNumber(data.totalPageviews) },
          ]} />
          <section className="card" aria-label={pulseT("Broken page list")} style={{ marginBottom: 16 }}>
            <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Paths to fix first")} </h2>
            {data.pages.length ? (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th> {pulseT("Page")} </th><th> {pulseT("Came from")} </th>
                      <th className="num"> {pulseT("Views")} </th><th className="num"> {pulseT("Visitors")} </th>
                      <th className="num"> {pulseT("Share")} </th><th> {pulseT("Last seen")} </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.pages.map((page) => (
                      <tr key={page.path}>
                        <td>
                          {page.path}
                          <div className="muted small">
                            {page.confirmed
                              ? pulseT("{0} confirmed by status code", [formatNumber(page.confirmed)])
                              : pulseT("Matched by path or title")}
                            {pulseT(" · first seen {0}", [fmtDate(page.firstSeen)])}
                          </div>
                        </td>
                        <td>
                          {page.referrers.length
                            ? page.referrers.map((ref) => (
                              <div key={ref.referrer}>
                                {ref.referrer}
                                <span className="muted small"> ({formatNumber(ref.views)})</span>
                              </div>
                            ))
                            : pulseT("Direct")}
                        </td>
                        <td className="num">{formatNumber(page.views)}</td>
                        <td className="num">{formatNumber(page.visitors)}</td>
                        <td className="num">{page.sharePct}%</td>
                        <td>{fmtDate(page.lastSeen)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty">
                <TriangleAlert size={22} style={{ display: "block", margin: "0 auto 8px" }} />
                 {pulseT("Nothing that looks like a not-found page in this period.")}
</div>
            )}
          </section>
          <section className="card" aria-label={pulseT("Confirm broken pages")}>
            <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Confirm a 404 from your site")} </h2>
            <p className="muted small">
               {pulseT("The tracker cannot read the HTTP status of the page it runs on. On your not-found page, call this once and Pulse records the visit as a confirmed 404 instead of matching by path or title.")}
</p>
            <pre className="small" aria-label={pulseT("Tagged link")} style={{
              background: "var(--sunken)", borderRadius: 12, padding: 12,
              overflowX: "auto", margin: 0,
            }}>{pulseT("window.pulse.notFound();")}</pre>
          </section>
        </>
      )}
    </>
  );
}

type CampaignLink = {
  id: string; name: string; url: string; source: string; medium: string;
  campaign: string; term: string | null; content: string | null;
  pageviews: number; visitors: number; createdAt: string;
};

const MEDIUM_OPTIONS = [
  { value: "email", label: "Email" },
  { value: "cpc", label: "Paid search (cpc)" },
  { value: "social", label: "Social" },
  { value: "referral", label: "Referral" },
  { value: "banner", label: "Banner" },
  { value: "affiliate", label: "Affiliate" },
  { value: "custom", label: "Custom" },
];

export function CampaignLinksView({ websiteId }: { websiteId: string }) {
  const [links, setLinks] = useState<CampaignLink[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<CampaignLink | null>(null);
  const [form, setForm] = useState({
    name: "", url: "", source: "", medium: "email", customMedium: "",
    campaign: "", term: "", content: "",
  });

  const load = useCallback(async () => {
    try {
      const data = await api<{ links: CampaignLink[] }>(
        `/api/pulse/websites/${websiteId}/campaign-links`);
      setLinks(data.links);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load campaign links"));
    }
  }, [websiteId]);
  useEffect(() => { load(); }, [load]);

  const medium = form.medium === "custom" ? form.customMedium.trim() : form.medium;
  const preview = (() => {
    try {
      const parsed = new URL(form.url.trim());
      if (!["http:", "https:"].includes(parsed.protocol)) return "";
      const set = (key: string, value: string) => {
        if (value.trim()) parsed.searchParams.set(key, value.trim());
      };
      set("utm_source", form.source);
      set("utm_medium", medium);
      set("utm_campaign", form.campaign);
      set("utm_term", form.term);
      set("utm_content", form.content);
      return parsed.toString();
    } catch {
      return "";
    }
  })();

  const copy = async (text: string) => {
    setNotice(await copyText(text)
      ? pulseT("Campaign link copied.")
      : pulseT("Copy did not work in this browser. Copy this link by hand: {0}", [text]));
  };

  const save = async () => {
    setBusy(true);
    try {
      const data = await api<{ links: CampaignLink[] }>(
        `/api/pulse/websites/${websiteId}/campaign-links`, {
          method: "POST",
          body: JSON.stringify({
            name: form.name, url: form.url, source: form.source,
            medium, campaign: form.campaign,
            term: form.term || null, content: form.content || null,
          }),
        });
      setLinks(data.links);
      setNotice(pulseT("Campaign link saved. Visits from it show in the UTM report."));
      setForm({
        name: "", url: "", source: "", medium: "email", customMedium: "",
        campaign: "", term: "", content: "",
      });
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not save the link"));
    } finally { setBusy(false); }
  };

  const remove = async () => {
    if (!confirmDelete) return;
    try {
      const data = await api<{ links: CampaignLink[] }>(
        `/api/pulse/websites/${websiteId}/campaign-links/${confirmDelete.id}`,
        { method: "DELETE" });
      setLinks(data.links);
      setNotice(pulseT("{0} deleted. Past campaign visits stay in the reports.", [confirmDelete.name]));
      setConfirmDelete(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not delete the link"));
    }
  };

  const field = (
    label: string, key: keyof typeof form, placeholder: string, hint?: string,
  ) => (
    <div className="field" style={{ marginBottom: 12 }}>
      <label htmlFor={`campaign-${key}`}>{label}</label>
      <input id={`campaign-${key}`} className="input" value={form[key]}
        placeholder={placeholder}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
      {hint && <p className="muted small" style={{ marginBottom: 0 }}>{hint}</p>}
    </div>
  );

  return (
    <>
      <PageHead title={pulseT("Campaign links")}
        description={pulseT("Build a tagged link for a campaign and keep it here. Saved links show the visits they brought in, matched by source, medium and campaign name.")}
        actions={(
          <Link prefetch={false} className="btn outline"
            href={`/websites/${websiteId}/utm`}> {pulseT("UTM report")} </Link>
        )} />
      <LoadError error={error} onRetry={load} />
      <Notice text={notice} />
      <div className="grid-2" style={{ marginBottom: 16 }}>
        <section className="card" aria-label={pulseT("Link builder")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Build a link")} </h2>
          {field("Name", "name", "Spring newsletter hero")}
          {field("Destination address", "url", "https://example.com/sale")}
          <div className="grid-2">
            {field("Source (utm_source)", "source", "newsletter")}
            <div className="field" style={{ marginBottom: 12 }}>
              <span className="field-label"> {pulseT("Medium (utm_medium)")} </span>
              <CustomSelect label={pulseT("Campaign medium")} value={form.medium}
                options={pulseOptions(MEDIUM_OPTIONS)}
                onChange={(value) => setForm({ ...form, medium: value })} />
            </div>
          </div>
          {form.medium === "custom"
            && field("Custom medium", "customMedium", "podcast")}
          {field("Campaign (utm_campaign)", "campaign", "spring-sale")}
          <div className="grid-2">
            {field("Term (optional)", "term", "trail shoes")}
            {field("Content (optional)", "content", "hero-button")}
          </div>
          <div className="field" style={{ marginBottom: 12 }}>
            <span className="field-label"> {pulseT("Tagged link")} </span>
            <pre className="small" style={{
              background: "var(--sunken)", borderRadius: 12, padding: 12,
              overflowX: "auto", margin: 0, whiteSpace: "pre-wrap",
              overflowWrap: "anywhere",
            }}>{preview || pulseT("Add a destination address to see the tagged link.")}</pre>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Button variant="primary"
              disabled={busy || !form.name.trim() || !preview
                || !form.source.trim() || !medium || !form.campaign.trim()}
              onClick={save}>
               {pulseT("Save link")}
</Button>
            <Button variant="outline" disabled={!preview} onClick={() => copy(preview)}>
              <Copy size={15} />  {pulseT("Copy link")}
</Button>
          </div>
        </section>
        <section className="card" aria-label={pulseT("Saved campaign links")}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Saved links")} </h2>
          {links.length ? (
            <ul className="timeline">
              {links.map((link) => (
                <li key={link.id}>
                  <span className="timeline-dot event" aria-hidden />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <strong>{link.name}</strong>
                    <div className="muted small" style={{ overflowWrap: "anywhere" }}>
                      {link.source} / {link.medium} / {link.campaign}
                      {link.term ? ` / ${link.term}` : ""}
                      {link.content ? ` / ${link.content}` : ""}
                    </div>
                    <div className="small" style={{ overflowWrap: "anywhere" }}>{link.url}</div>
                    <div className="muted small">
                      {formatNumber(link.visitors)}  {pulseT("visitors,")} {" "}
                      {formatNumber(link.pageviews)}  {pulseT("pageviews matched so far")}
</div>
                    <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                      <Button variant="outline" size="sm" onClick={() => copy(link.url)}>
                        <Copy size={14} />  {pulseT("Copy")}
</Button>
                      <Button variant="quiet" size="sm"
                        aria-label={`Delete ${link.name}`}
                        onClick={() => setConfirmDelete(link)}>
                        <Trash2 size={14} />  {pulseT("Delete")}
</Button>
                    </div>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="empty">
              <Link2 size={22} style={{ display: "block", margin: "0 auto 8px" }} />
               {pulseT("No saved campaign links yet. Build the first one on the left.")}
</div>
          )}
        </section>
      </div>
      {confirmDelete && (
        <Dialog title={`Delete ${confirmDelete.name}?`}
          description={pulseT("The saved link is removed. Visits already recorded under its campaign stay in the reports.")}
          onClose={() => setConfirmDelete(null)}>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button variant="outline" onClick={() => setConfirmDelete(null)}> {pulseT("Keep it")} </Button>
            <Button variant="danger" onClick={remove}> {pulseT("Delete link")} </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

type SiteCompare = {
  id: string; name: string; domain: string | null;
  pageviews: number; visitors: number; visits: number; bounceRate: number;
  previous: { pageviews: number; visitors: number; visits: number };
  topPages: { x: string; y: number }[];
  topReferrers: { x: string; y: number }[];
  series: { x: string; pageviews: number; visitors: number }[];
};

function changeLabel(value: number, prev: number) {
  if (!prev) return value ? "new" : "no change";
  const pct = Math.round(((value - prev) / prev) * 1000) / 10;
  return `${pct >= 0 ? "+" : ""}${pct}% vs previous`;
}

function SiteColumn({ site }: { site: SiteCompare }) {
  const max = Math.max(1, ...site.series.map((point) => point.pageviews));
  return (
    <section className="card" aria-label={site.name}>
      <h2 style={{ fontSize: 18, margin: "0 0 2px" }}>{site.name}</h2>
      <p className="muted small" style={{ marginTop: 0 }}>{site.domain || pulseT("No domain set")}</p>
      <div className="grid-2" style={{ marginBottom: 16 }}>
        {[
          ["Visitors", site.visitors, site.previous.visitors],
          ["Pageviews", site.pageviews, site.previous.pageviews],
          ["Visits", site.visits, site.previous.visits],
        ].map(([label, value, prev]) => (
          <div key={String(label)}>
            <div className="eyebrow">{label}</div>
            <div className="stat-value">{formatNumber(Number(value))}</div>
            <div className="muted small">{changeLabel(Number(value), Number(prev))}</div>
          </div>
        ))}
        <div>
          <div className="eyebrow"> {pulseT("Bounce rate")} </div>
          <div className="stat-value">{site.bounceRate}%</div>
          <div className="muted small"> {pulseT("single-page visits")} </div>
        </div>
      </div>
      <div aria-label={`${site.name} pageviews by day`} style={{
        display: "flex", alignItems: "flex-end", gap: 2, height: 72,
        marginBottom: 16,
      }}>
        {site.series.map((point) => (
          <div key={point.x} title={`${point.x.slice(0, 10)}: ${point.pageviews} pageviews`}
            style={{
              flex: 1, minWidth: 2, borderRadius: 3,
              height: `${Math.max(4, (point.pageviews / max) * 100)}%`,
              background: "var(--chart-primary)",
            }} />
        ))}
      </div>
      <h3 style={{ fontSize: 14 }}> {pulseT("Top pages")} </h3>
      <MetricList rows={site.topPages.map((row) => ({ label: row.x, value: row.y }))} />
      <h3 style={{ fontSize: 14, marginTop: 16 }}> {pulseT("Top referrers")} </h3>
      <MetricList rows={site.topReferrers.map((row) => ({
        label: row.x === "(none)" ? "Direct / none" : row.x, value: row.y,
      }))} />
      <Link prefetch={false} className="btn outline sm" style={{ marginTop: 16 }}
        href={`/websites/${site.id}`}> {pulseT("Open overview")} </Link>
    </section>
  );
}

export function CompareWebsitesView() {
  const [days, setDays] = useState("30");
  const [aId, setAId] = useState("");
  const [bId, setBId] = useState("");
  const [data, setData] = useState<{
    websites: { id: string; name: string; domain: string | null }[];
    a: SiteCompare; b: SiteCompare;
  } | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ days });
      if (aId) params.set("a", aId);
      if (bId) params.set("b", bId);
      const result = await api<NonNullable<typeof data>>(
        `/api/pulse/compare-websites?${params}`);
      setData(result);
      if (!aId) setAId(result.a.id);
      if (!bId) setBId(result.b.id);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not compare websites"));
    }
  }, [days, aId, bId]);
  useEffect(() => { load(); }, [load]);

  const options = (data?.websites || []).map((site) => ({
    value: site.id, label: site.name,
  }));
  return (
    <>
      <PageHead title={pulseT("Compare websites")}
        description={pulseT("Two of your websites side by side for the same period, with the change against the period before it.")}
        actions={<PeriodPicker value={days} onChange={setDays} />} />
      <LoadError error={error} onRetry={load} />
      {data && data.websites.length < 2 && (
        <section className="card empty">
          <p> {pulseT("Add a second website to compare them here.")} </p>
          <Link prefetch={false} className="btn outline" href="/websites"> {pulseT("Websites")} </Link>
        </section>
      )}
      {data && data.websites.length >= 2 && (
        <>
          <div className="grid-2" style={{ marginBottom: 16 }}>
            <div className="field">
              <span className="field-label"> {pulseT("First website")} </span>
              <CustomSelect label={pulseT("First website")} value={aId || data.a.id}
                options={options} onChange={setAId} />
            </div>
            <div className="field">
              <span className="field-label"> {pulseT("Second website")} </span>
              <CustomSelect label={pulseT("Second website")} value={bId || data.b.id}
                options={options} onChange={setBId} />
            </div>
          </div>
          {data.a.id === data.b.id && (
            <p className="small" role="status" style={{ margin: "0 0 16px" }}>
               {pulseT("Both sides show the same website. Pick a different one on either side.")}
</p>
          )}
          <div className="grid-2">
            <SiteColumn site={data.a} />
            <SiteColumn site={data.b} />
          </div>
        </>
      )}
      {!data && !error && <div className="card empty"> {pulseT("Loading websites")} </div>}
    </>
  );
}
