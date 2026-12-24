"use client";
import { translate as pulseT, translateOptions as pulseOptions, getStoredLocale } from "../../i18n";
import { useCallback, useEffect, useState } from "react";
import { CustomSelect } from "@pulse/ui";
import { api, formatNumber } from "@/lib/api";

// Google Ads panel: campaign impressions, clicks, cost and conversions
// read live from the Ads API over the website Google connection. The
// developer token is a real credential step and is named as one when
// it is missing.

type Campaign = {
  campaignId: string; campaignName: string; status: string;
  impressions: number; clicks: number; costMicros: number;
  conversions: number; ctr: number; averageCpcMicros: number;
};

type Data = {
  configured: boolean; connected: boolean; developerTokenSet: boolean;
  customers: { customerId: string }[]; customerId: string | null;
  campaigns: Campaign[];
  totals: {
    impressions: number; clicks: number; costMicros: number; conversions: number;
  } | null;
  message?: string;
};

const RANGES = [
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
  { value: "365", label: "Last year" },
];

const money = (micros: number) =>
  (micros / 1_000_000).toLocaleString(getStoredLocale(), {
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  });

export function GoogleAdsPanel({ websiteId }: { websiteId: string }) {
  const [days, setDays] = useState("30");
  const [customerId, setCustomerId] = useState("");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ days });
      if (customerId) params.set("customerId", customerId);
      const next = await api<Data>(
        `/api/websites/${websiteId}/google-ads?${params.toString()}`,
      );
      setData(next);
      setError("");
      if (!customerId && next.customerId) setCustomerId(next.customerId);
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load Google Ads data"));
    }
  }, [websiteId, days, customerId]);

  useEffect(() => { load(); }, [load]);

  const chooseCustomer = async (value: string) => {
    setCustomerId(value);
    await api("/api/google/status", {
      method: "PUT",
      body: JSON.stringify({ websiteId, adsCustomerId: value }),
    }).catch((err) => setError(
      pulseT("Google Ads account choice could not be saved: {0}", [err instanceof Error ? err.message : "the server did not answer"])));
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1> {pulseT("Ads")} </h1>
          <p> {pulseT("Google Ads campaign spend and clicks for this website.")} </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {data && data.customers.length > 1 && (
            <CustomSelect label={pulseT("Google Ads account")} value={customerId}
              options={data.customers.map((customer) => ({
                value: customer.customerId, label: pulseT("Account {0}", [customer.customerId]),
              }))}
              onChange={chooseCustomer} minWidth={200} />
          )}
          <CustomSelect label={pulseT("Period")} value={days} options={pulseOptions(RANGES)}
            onChange={setDays} minWidth={150} align="right" />
        </div>
      </div>
      {error && <p className="error-text" role="alert">{error}</p>}
      {!data && !error && <div className="card empty"> {pulseT("Reading Google Ads")} </div>}
      {data && data.message && (
        <section className="card" aria-label={pulseT("Google Ads setup")}>
          <p className="muted small" style={{ marginTop: 0 }}>{data.message}</p>
          {data.configured && !data.connected && (
            <a className="btn primary" href={`/websites/${websiteId}/import`}>
               {pulseT("Connect Google")}
</a>
          )}
        </section>
      )}
      {data?.connected && data.developerTokenSet && data.customerId && data.totals && (
        <section className="card" aria-label={pulseT("Campaigns")}>
          <p className="muted small" style={{ marginTop: 0 }}>
             {pulseT("Account")} {data.customerId} {pulseT(", last")} {days}  {pulseT("days.")} {" "}
            {formatNumber(data.totals.impressions)}  {pulseT("impressions,")} {" "}
            {formatNumber(data.totals.clicks)}  {pulseT("clicks, cost")} {" "}
            {money(data.totals.costMicros)}  {pulseT("in the account currency,")} {" "}
            {data.totals.conversions.toLocaleString()}  {pulseT("conversions.")}
</p>
          {data.campaigns.length ? (
            <div className="table-wrap">
              <table className="data-table" style={{ minWidth: 0 }}>
                <thead>
                  <tr>
                    <th> {pulseT("Campaign")} </th><th> {pulseT("Status")} </th>
                    <th className="num"> {pulseT("Impressions")} </th>
                    <th className="num"> {pulseT("Clicks")} </th>
                    <th className="num"> {pulseT("CTR")} </th>
                    <th className="num"> {pulseT("Avg CPC")} </th>
                    <th className="num"> {pulseT("Cost")} </th>
                    <th className="num"> {pulseT("Conversions")} </th>
                  </tr>
                </thead>
                <tbody>
                  {data.campaigns.map((row) => (
                    <tr key={row.campaignId}>
                      <td>{row.campaignName}</td>
                      <td className="muted">{row.status.toLowerCase()}</td>
                      <td className="num">{formatNumber(row.impressions)}</td>
                      <td className="num">{formatNumber(row.clicks)}</td>
                      <td className="num">{(row.ctr * 100).toFixed(1)}%</td>
                      <td className="num">{money(row.averageCpcMicros)}</td>
                      <td className="num">{money(row.costMicros)}</td>
                      <td className="num">{row.conversions.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <div className="empty"> {pulseT("No campaign activity in this range.")} </div>}
        </section>
      )}
    </>
  );
}
