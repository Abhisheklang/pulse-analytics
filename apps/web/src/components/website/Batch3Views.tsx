"use client";
import { translate as pulseT, getStoredLocale } from "../../i18n";
import { useCallback, useEffect, useState } from "react";
import { CustomSelect } from "@pulse/ui";
import { api, formatDuration, formatNumber } from "@/lib/api";
import { StatCells } from "@/components/AnalyticsControls";
import { LoadError } from "@/components/Reports";
import { Notice, PageHead, PeriodPicker, tabListKeyDown } from "@/components/pulse-shared";

// Search keywords, engagement and monthly cohorts.

function LimitsCard({ limits }: { limits: string[] }) {
  return (
    <section className="card" aria-label={pulseT("Limits")}>
      <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("What this cannot show")} </h2>
      <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>
        {limits.map((limit) => <li key={limit} style={{ marginBottom: 6 }}>{limit}</li>)}
      </ul>
    </section>
  );
}

type SearchData = {
  totalPageviews: number; searchViews: number; searchVisits: number;
  keywordVisits: number; notProvidedVisits: number; keywordSharePct: number;
  truncated: boolean;
  engines: { name: string; visits: number; withKeyword: number; keywordSharePct: number }[];
  keywords: {
    keyword: string; engines: string[]; visits: number; visitors: number;
    views: number; sharePct: number; landings: { path: string; views: number }[];
  }[];
  limits: string[];
};

export function SearchKeywordsView({ websiteId }: { websiteId: string }) {
  const [days, setDays] = useState("30");
  const [data, setData] = useState<SearchData | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setData(await api(`/api/pulse/websites/${websiteId}/search-keywords?days=${days}`));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load search keywords"));
    }
  }, [websiteId, days]);
  useEffect(() => { load(); }, [load]);
  return (
    <>
      <PageHead title={pulseT("Search keywords")}
        description={pulseT("Words people typed before arriving, read from the search referrer when the engine sends them. Most engines do not, and this screen says how much is missing.")}
        actions={<PeriodPicker value={days} onChange={setDays} />} />
      <LoadError error={error} onRetry={load} />
      {!data && !error && <div className="card empty"> {pulseT("Reading search referrers")} </div>}
      {data && (
        <>
          <StatCells cells={[
            { label: pulseT("Search visits"), value: formatNumber(data.searchVisits) },
            {
              label: pulseT("With keywords"), value: formatNumber(data.keywordVisits),
              hint: pulseT("{0}% of search visits", [data.keywordSharePct]),
            },
            { label: pulseT("Not provided"), value: formatNumber(data.notProvidedVisits) },
            { label: pulseT("Keywords seen"), value: formatNumber(data.keywords.length) },
          ]} />
          {data.truncated && (
            <Notice text={pulseT("Only the most recent referrer rows were read for this period, so older visits in the range may be missing.")} />
          )}
          <div className="grid-2" style={{ marginBottom: 16 }}>
            <section className="card" aria-label={pulseT("Keywords")}>
              <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Keywords that brought visits")} </h2>
              {data.keywords.length ? (
                <div className="table-wrap">
                  <table className="data-table" style={{ minWidth: 0 }}>
                    <thead>
                      <tr>
                        <th> {pulseT("Keyword")} </th><th> {pulseT("Landed on")} </th>
                        <th className="num"> {pulseT("Visits")} </th><th className="num"> {pulseT("Share")} </th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.keywords.map((row) => (
                        <tr key={row.keyword}>
                          <td>
                            {row.keyword}
                            <div className="muted small">{row.engines.join(", ")}</div>
                          </td>
                          <td>
                            {row.landings.map((landing) => (
                              <div key={landing.path}>
                                {landing.path}
                                <span className="muted small"> ({formatNumber(landing.views)})</span>
                              </div>
                            ))}
                          </td>
                          <td className="num">{formatNumber(row.visits)}</td>
                          <td className="num">{row.sharePct}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="empty">
                   {pulseT("No search referrer carried keywords in this period. The visits below still show which engines sent people here.")}
</div>
              )}
            </section>
            <section className="card" aria-label={pulseT("Search engines")}>
              <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Engines")} </h2>
              {data.engines.length ? (
                <div className="table-wrap">
                  <table className="data-table" style={{ minWidth: 0 }}>
                    <thead>
                      <tr>
                        <th> {pulseT("Engine")} </th><th className="num"> {pulseT("Visits")} </th>
                        <th className="num"> {pulseT("With keywords")} </th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.engines.map((engine) => (
                        <tr key={engine.name}>
                          <td>{engine.name}</td>
                          <td className="num">{formatNumber(engine.visits)}</td>
                          <td className="num">
                            {formatNumber(engine.withKeyword)}
                            <span className="muted small"> ({engine.keywordSharePct}%)</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <div className="empty"> {pulseT("No search engine referrers in this period.")} </div>}
              <p className="muted small" style={{ marginBottom: 0 }}>
                 {pulseT("This report uses only referrer data Pulse already collected. Impressions, positions and clicks that did not become a visit are in the Search Console panel below.")}
</p>
            </section>
          </div>
          <LimitsCard limits={data.limits} />
        </>
      )}
    </>
  );
}

type EngagementData = {
  totalPageviews: number; visits: number;
  totals: {
    scrollSamples: number; scrollCoveragePct: number;
    outboundClicks: number; downloads: number; formSubmissions: number;
    pageTimeSamples: number; pageTimeCoveragePct: number;
    avgPageSeconds: number;
  };
  pageTime: {
    path: string; samples: number; visitors: number;
    avgSeconds: number; medianSeconds: number; totalSeconds: number;
  }[];
  scroll: {
    path: string; samples: number; visitors: number; avgDepth: number;
    medianDepth: number;
    reach25: { pct: number }; reach50: { pct: number };
    reach75: { pct: number }; reach90: { pct: number }; reach100: { pct: number };
  }[];
  outbound: {
    domain: string; path: string; clicks: number; visitors: number;
    fromPages: number; exampleFrom: string;
  }[];
  downloads: {
    fileName: string; extension: string; domain: string | null;
    downloads: number; visitors: number; exampleFrom: string;
  }[];
  forms: {
    formName: string; actionPath: string | null; method: string | null;
    submissions: number; visitors: number; avgFields: number | null;
    exampleFrom: string;
  }[];
  limits: string[];
};

const ENGAGEMENT_TABS = [
  { value: "page-time", label: "Time on page" },
  { value: "scroll", label: "Scroll depth" },
  { value: "outbound", label: "Outbound links" },
  { value: "downloads", label: "Downloads" },
  { value: "forms", label: "Forms" },
] as const;

export function EngagementView({ websiteId }: { websiteId: string }) {
  const [days, setDays] = useState("30");
  const [tab, setTab] = useState<string>("page-time");
  const [data, setData] = useState<EngagementData | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setData(await api(`/api/pulse/websites/${websiteId}/engagement?days=${days}`));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load engagement"));
    }
  }, [websiteId, days]);
  useEffect(() => { load(); }, [load]);
  return (
    <>
      <PageHead title={pulseT("Engagement")}
        description={pulseT("How long people stay on each page, how far they read, which links take them away, which files they download, and which forms they submit. Form field values are never recorded.")}
        actions={<PeriodPicker value={days} onChange={setDays} />} />
      <LoadError error={error} onRetry={load} />
      {!data && !error && <div className="card empty"> {pulseT("Loading engagement")} </div>}
      {data && (
        <>
          <StatCells cells={[
            {
              label: pulseT("Average time on page"),
              value: formatDuration(data.totals.avgPageSeconds),
              hint: pulseT("{0}% of pageviews measured", [data.totals.pageTimeCoveragePct]),
            },
            {
              label: pulseT("Scroll samples"), value: formatNumber(data.totals.scrollSamples),
              hint: pulseT("{0}% of pageviews", [data.totals.scrollCoveragePct]),
            },
            { label: pulseT("Outbound clicks"), value: formatNumber(data.totals.outboundClicks) },
            { label: pulseT("Downloads"), value: formatNumber(data.totals.downloads) },
            { label: pulseT("Form submissions"), value: formatNumber(data.totals.formSubmissions) },
          ]} />
          <div role="tablist" aria-label={pulseT("Engagement sections")}
            style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }} onKeyDown={tabListKeyDown}>
            {ENGAGEMENT_TABS.map((item) => (
              <button key={item.value} role="tab" type="button"
                aria-selected={tab === item.value}
                className={`btn sm ${tab === item.value ? "primary" : "outline"}`}
                onClick={() => setTab(item.value)}>
                {pulseT(item.label)}
              </button>
            ))}
          </div>

          {tab === "page-time" && (
            <section className="card" aria-label={pulseT("Time on page by page")} style={{ marginBottom: 16 }}>
              <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Time on page")} </h2>
              {data.pageTime.length ? (
                <div className="table-wrap">
                  <table className="data-table" style={{ minWidth: 0 }}>
                    <thead>
                      <tr>
                        <th> {pulseT("Page")} </th><th className="num"> {pulseT("Page views measured")} </th>
                        <th className="num"> {pulseT("Visitors")} </th>
                        <th className="num"> {pulseT("Average")} </th><th className="num"> {pulseT("Median")} </th>
                        <th className="num"> {pulseT("Total time")} </th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.pageTime.map((row) => (
                        <tr key={row.path}>
                          <td>{row.path}</td>
                          <td className="num">{formatNumber(row.samples)}</td>
                          <td className="num">{formatNumber(row.visitors)}</td>
                          <td className="num">{formatDuration(row.avgSeconds)}</td>
                          <td className="num">{formatDuration(row.medianSeconds)}</td>
                          <td className="num">{formatDuration(row.totalSeconds)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <div className="empty"> {pulseT("No time on page recorded yet. It arrives while visitors keep pages open with the tracker on them.")} </div>}
              <p className="muted small" style={{ marginBottom: 0 }}>
                 {pulseT("Visible time only, capped at one hour per page view. Switch it off with")} <code> {pulseT("data-page-time=&quot;false&quot;")} </code>  {pulseT("on the tracker tag.")}
</p>
            </section>
          )}

          {tab === "scroll" && (
            <section className="card" aria-label={pulseT("Scroll depth by page")} style={{ marginBottom: 16 }}>
              <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Scroll depth by page")} </h2>
              {data.scroll.length ? (
                <div className="table-wrap">
                  <table className="data-table" style={{ minWidth: 0 }}>
                    <thead>
                      <tr>
                        <th> {pulseT("Page")} </th><th className="num"> {pulseT("Samples")} </th>
                        <th className="num"> {pulseT("Average")} </th><th className="num"> {pulseT("Median")} </th>
                        <th className="num"> {pulseT("Reached 50%")} </th>
                        <th className="num"> {pulseT("Reached 75%")} </th>
                        <th className="num"> {pulseT("Reached end")} </th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.scroll.map((row) => (
                        <tr key={row.path}>
                          <td>{row.path}</td>
                          <td className="num">{formatNumber(row.samples)}</td>
                          <td className="num">{row.avgDepth}%</td>
                          <td className="num">{row.medianDepth}%</td>
                          <td className="num">{row.reach50.pct}%</td>
                          <td className="num">{row.reach75.pct}%</td>
                          <td className="num">{row.reach100.pct}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <div className="empty"> {pulseT("No scroll depth recorded yet. It arrives as visitors leave or hide pages with the tracker on them.")} </div>}
              <p className="muted small" style={{ marginBottom: 0 }}>
                 {pulseT("Switch it off with")} <code> {pulseT("data-scroll-depth=&quot;false&quot;")} </code>  {pulseT("on the tracker tag.")}
</p>
            </section>
          )}

          {tab === "outbound" && (
            <section className="card" aria-label={pulseT("Outbound link clicks")} style={{ marginBottom: 16 }}>
              <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Outbound link clicks")} </h2>
              {data.outbound.length ? (
                <div className="table-wrap">
                  <table className="data-table" style={{ minWidth: 0 }}>
                    <thead>
                      <tr>
                        <th> {pulseT("Destination")} </th><th> {pulseT("Clicked from")} </th>
                        <th className="num"> {pulseT("Clicks")} </th><th className="num"> {pulseT("Visitors")} </th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.outbound.map((row) => (
                        <tr key={`${row.domain}${row.path}`}>
                          <td>{row.domain}{row.path === "/" ? "" : row.path}</td>
                          <td>
                            {row.exampleFrom}
                            {row.fromPages > 1 && (
                              <span className="muted small">  {pulseT("and")} {row.fromPages - 1}  {pulseT("more pages")} </span>
                            )}
                          </td>
                          <td className="num">{formatNumber(row.clicks)}</td>
                          <td className="num">{formatNumber(row.visitors)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <div className="empty"> {pulseT("No outbound clicks recorded yet.")} </div>}
              <p className="muted small" style={{ marginBottom: 0 }}>
                 {pulseT("A different hostname counts as outbound, including a subdomain. Switch it off with")} <code> {pulseT("data-outbound-links=&quot;false&quot;")} </code>.
              </p>
            </section>
          )}

          {tab === "downloads" && (
            <section className="card" aria-label={pulseT("File downloads")} style={{ marginBottom: 16 }}>
              <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("File downloads")} </h2>
              {data.downloads.length ? (
                <div className="table-wrap">
                  <table className="data-table" style={{ minWidth: 0 }}>
                    <thead>
                      <tr>
                        <th> {pulseT("File")} </th><th> {pulseT("Downloaded from")} </th>
                        <th className="num"> {pulseT("Downloads")} </th><th className="num"> {pulseT("Visitors")} </th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.downloads.map((row) => (
                        <tr key={`${row.domain || ""}${row.fileName}`}>
                          <td>
                            {row.fileName}
                            {row.domain && <div className="muted small">{row.domain}</div>}
                          </td>
                          <td>{row.exampleFrom}</td>
                          <td className="num">{formatNumber(row.downloads)}</td>
                          <td className="num">{formatNumber(row.visitors)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <div className="empty"> {pulseT("No downloads recorded yet.")} </div>}
              <p className="muted small" style={{ marginBottom: 0 }}>
                 {pulseT("Links with a download attribute or a known file extension count. A click is a download start, not proof the file arrived. Switch it off with")} <code> {pulseT("data-downloads=&quot;false&quot;")} </code>.
              </p>
            </section>
          )}

          {tab === "forms" && (
            <section className="card" aria-label={pulseT("Form submissions")} style={{ marginBottom: 16 }}>
              <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Form submissions")} </h2>
              {data.forms.length ? (
                <div className="table-wrap">
                  <table className="data-table" style={{ minWidth: 0 }}>
                    <thead>
                      <tr>
                        <th> {pulseT("Form")} </th><th> {pulseT("Submitted from")} </th>
                        <th className="num"> {pulseT("Fields")} </th>
                        <th className="num"> {pulseT("Submissions")} </th>
                        <th className="num"> {pulseT("Visitors")} </th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.forms.map((row) => (
                        <tr key={`${row.formName}${row.actionPath || ""}`}>
                          <td>
                            {row.formName}
                            <div className="muted small">
                              {row.method || pulseT("POST")} {row.actionPath || ""}
                            </div>
                          </td>
                          <td>{row.exampleFrom}</td>
                          <td className="num">{row.avgFields ?? ""}</td>
                          <td className="num">{formatNumber(row.submissions)}</td>
                          <td className="num">{formatNumber(row.visitors)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <div className="empty"> {pulseT("No form submissions recorded yet.")} </div>}
              <p className="muted small" style={{ marginBottom: 0 }}>
                 {pulseT("Name a form with")} <code> {pulseT("data-pulse-form=&quot;newsletter&quot;")} </code> {pulseT(", or Pulse uses its id or name. Field names and values are never sent. Switch it off with")} <code> {pulseT("data-forms=&quot;false&quot;")} </code>.
              </p>
            </section>
          )}
          <LimitsCard limits={data.limits} />
        </>
      )}
    </>
  );
}

type CohortData = {
  months: number; totalVisitors: number; identifiedVisitors: number;
  identifiedSharePct: number; month1ReturnPct: number;
  month1Returned: number; month1Base: number; maxOffset: number;
  cohorts: {
    month: string; size: number; identified: number; identifiedSharePct: number;
    values: { offset: number; visitors: number | null; rate: number | null }[];
  }[];
  limits: string[];
};

const monthLabel = (month: string) => {
  const [year, value] = month.split("-").map(Number);
  return new Date(Date.UTC(year, value - 1, 1))
    .toLocaleDateString(getStoredLocale(), { month: "short", year: "numeric", timeZone: "UTC" });
};

export function MonthlyCohortsView({ websiteId }: { websiteId: string }) {
  const [months, setMonths] = useState("12");
  const [data, setData] = useState<CohortData | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setData(await api(`/api/pulse/websites/${websiteId}/monthly-cohorts?months=${months}`));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load monthly cohorts"));
    }
  }, [websiteId, months]);
  useEffect(() => { load(); }, [load]);
  const visible = data?.cohorts.filter((row) => row.size > 0) || [];
  return (
    <>
      <PageHead title={pulseT("Monthly cohorts")}
        description={pulseT("Visitors grouped by the month they first arrived, and how many came back in each later month.")}
        actions={(
          <CustomSelect label={pulseT("Cohort months")} value={months} onChange={setMonths}
            options={[
              { value: "6", label: pulseT("Last 6 months") },
              { value: "12", label: pulseT("Last 12 months") },
              { value: "24", label: pulseT("Last 24 months") },
            ]} minWidth={170} align="right" />
        )} />
      <LoadError error={error} onRetry={load} />
      {!data && !error && <div className="card empty"> {pulseT("Building cohorts")} </div>}
      {data && (
        <>
          <StatCells cells={[
            { label: pulseT("New visitors in cohorts"), value: formatNumber(data.totalVisitors) },
            {
              label: pulseT("Back the next month"), value: `${data.month1ReturnPct}%`,
              hint: pulseT("{0} of {1}", [formatNumber(data.month1Returned), formatNumber(data.month1Base)]),
            },
            {
              label: pulseT("Identified visitors"), value: `${data.identifiedSharePct}%`,
              hint: pulseT("{0} can be followed across months", [formatNumber(data.identifiedVisitors)]),
            },
            { label: pulseT("Cohorts with visitors"), value: formatNumber(visible.length) },
          ]} />
          <section className="card" aria-label={pulseT("Monthly cohort grid")} style={{ marginBottom: 16 }}>
            <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("First-visit month cohorts")} </h2>
            {visible.length ? (
              <div className="table-wrap">
                <table className="data-table" style={{ minWidth: 760 }}>
                  <thead>
                    <tr>
                      <th> {pulseT("First visit")} </th><th className="num"> {pulseT("Visitors")} </th>
                      <th className="num"> {pulseT("Identified")} </th>
                      {Array.from({ length: Math.min(data.maxOffset, 11) + 1 }, (_, offset) => (
                        <th key={offset} className="num"> {pulseT("Month")} {offset}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((row) => (
                      <tr key={row.month}>
                        <td style={{ whiteSpace: "nowrap" }}>{monthLabel(row.month)}</td>
                        <td className="num">{formatNumber(row.size)}</td>
                        <td className="num">{row.identifiedSharePct}%</td>
                        {row.values.slice(0, 12).map((value) => (
                          <td key={value.offset} className="num"
                            title={value.visitors === null
                              ? "This month has not happened yet"
                              : `${formatNumber(value.visitors)} of ${formatNumber(row.size)} visitors`}
                            style={{
                              background: value.rate
                                ? `color-mix(in srgb, var(--chart-primary) ${Math.round((0.06 + Math.min(0.75, value.rate / 100)) * 100)}%, transparent)`
                                : undefined,
                              color: (value.rate || 0) > 55 ? "#fff" : undefined,
                              fontWeight: value.offset === 0 ? 600 : undefined,
                            }}>
                            {value.rate === null ? "" : `${value.rate}%`}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <div className="empty"> {pulseT("No first visits in these months yet.")} </div>}
            <p className="muted small" style={{ marginBottom: 0 }}>
               {pulseT("Month 0 is the first-visit month. Later columns show the share who visited again. Darker cells mean more came back.")}
</p>
          </section>
          <LimitsCard limits={data.limits} />
        </>
      )}
    </>
  );
}
