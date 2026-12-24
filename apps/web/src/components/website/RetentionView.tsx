"use client";
import { translate as pulseT, getStoredLocale } from "../../i18n";
import {useCallback, useEffect, useState} from "react";
import { CustomSelect } from "@pulse/ui";
import { api, formatNumber } from "@/lib/api";
import { StatCells } from "@/components/AnalyticsControls";
import { LoadError, ReportHeader, useReportQuery } from "@/components/Reports";

type Retention = {
  unit: string;
  identifiedVisitors?: number;
  cohorts: {
    period: string; size: number;
    values: { offset: number; visitors: number; rate: number }[];
  }[];
};

export function RetentionView({ websiteId }: { websiteId: string }) {
  const { range, setRange, filters, setFilters, ready, query } = useReportQuery();
  const [unit, setUnit] = useState("week");
  const [data, setData] = useState<Retention | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      setData(await api<Retention>(`/api/websites/${websiteId}/retention?${query}&unit=${unit}`));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load retention"));
    }
  }, [websiteId, query, ready, unit]);

  useEffect(() => { load(); }, [load]);

  const cohorts = data?.cohorts || [];
  const totalSize = cohorts.reduce((a, c) => a + c.size, 0);
  const returned = cohorts.reduce(
    (a, c) => a + (c.values.find((v) => v.offset === 1)?.visitors || 0), 0,
  );
  const label = unit === "week" ? "Week" : "Day";

  return (
    <>
      <ReportHeader websiteId={websiteId} title={pulseT("Retention")}
        description={pulseT("Visitors grouped by when they first arrived, and how many came back in each later period. Identified users count once across sessions and devices.")}
        range={range} setRange={setRange} filters={filters} setFilters={setFilters}
        actions={(
          <CustomSelect label={pulseT("Cohort period")} value={unit}
            options={[
              { value: "week", label: pulseT("Weekly cohorts") },
              { value: "day", label: pulseT("Daily cohorts") },
            ]}
            onChange={setUnit} />
        )} />
      <LoadError error={error} onRetry={load} />

      {data && (
        <StatCells cells={[
          { label: pulseT("New visitors in cohorts"), value: formatNumber(totalSize) },
          {
            label: pulseT("Back in {0} 1", [label.toLowerCase()]),
            value: totalSize ? `${Math.round((returned / totalSize) * 1000) / 10}%` : "0%",
            hint: pulseT("{0} visitors returned", [formatNumber(returned)]),
          },
          { label: pulseT("Cohorts"), value: formatNumber(cohorts.length) },
          {
            label: pulseT("Identified visitors"),
            value: formatNumber(data.identifiedVisitors || 0),
            hint: pulseT("Merged across sessions and devices"),
          },
        ]} />
      )}

      <section className="card" aria-label={pulseT("Retention cohort grid")}>
        {!cohorts.length
          ? <div className="empty"> {pulseT("No new visitors in this range, so there are no cohorts to show.")} </div>
          : (
            <div className="table-wrap">
              <table className="data-table" style={{ minWidth: 720 }}>
                <thead>
                  <tr>
                    <th> {pulseT("First seen")} </th>
                    <th className="num"> {pulseT("Visitors")} </th>
                    {cohorts[0].values.map((v) => (
                      <th key={v.offset} className="num">{label} {v.offset}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {cohorts.map((cohort) => (
                    <tr key={cohort.period}>
                      <td style={{ whiteSpace: "nowrap" }}>
                        {new Date(cohort.period).toLocaleDateString(getStoredLocale(), {
                          month: "short", day: "numeric", year: "numeric",
                        })}
                      </td>
                      <td className="num">{formatNumber(cohort.size)}</td>
                      {cohort.values.map((value) => (
                        <td key={value.offset} className="num"
                          title={`${formatNumber(value.visitors)} of ${formatNumber(cohort.size)} visitors`}
                          style={{
                            background: value.rate
                              ? `color-mix(in srgb, var(--chart-primary) ${Math.round((0.06 + Math.min(0.75, value.rate / 100)) * 100)}%, transparent)`
                              : undefined,
                            color: value.rate > 55 ? "#fff" : undefined,
                            fontWeight: value.offset === 0 ? 600 : undefined,
                          }}>
                          {value.rate}%
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        <p className="muted small" style={{ marginBottom: 0 }}>
           {pulseT("Each row is a group of first-time visitors.")} {label}  {pulseT("0 is their first")} {label.toLowerCase()} {pulseT("; later columns show the share who visited again. Darker cells mean more came back. A visitor identified with identify() is one person here even on another device; anonymous visitors are counted by their visitor session.")}
</p>
      </section>
    </>
  );
}

