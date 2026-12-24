import { websiteRoute } from "@/server/route";
import { ApiError } from "@/server/errors";
import {
  googleAccessToken, googleConfig, isoDaysAgo, listSearchConsoleSites,
  loadGoogleConnection, querySearchConsole,
} from "@/server/google";

// Search Console reads for one website over its Google connection.
// Queries and pages with clicks, impressions, click-through rate and
// average position. Config-required and not-connected are returned as
// plain states the panel renders, not as errors. Share links never
// reach this: it uses the stored Google grant.
export const GET = websiteRoute(async ({ websiteId, query, user }) => {
  if (user.authVia !== "session") {
    throw new ApiError(403, "forbidden",
      "API keys cannot read connected Google data. Sign in instead.");
  }
  const config = googleConfig();
  if (!config.configured) {
    return {
      configured: false, connected: false, siteUrl: null,
      queries: [], pages: [], totals: null,
      message: "Google is not configured on this install. An admin sets GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, then this screen connects to Search Console.",
    };
  }
  const connection = await loadGoogleConnection(websiteId);
  if (!connection) {
    return {
      configured: true, connected: false, siteUrl: null,
      queries: [], pages: [], totals: null,
      message: "Connect Google on the import screen, then choose the Search Console site for this website.",
    };
  }
  const days = Math.min(Math.max(Number(query.get("days")) || 28, 1), 365);
  const { token } = await googleAccessToken(websiteId);
  const sites = await listSearchConsoleSites(token)
    .catch((error) => { console.error("Search Console site list failed", error); return []; });
  const siteUrl = query.get("siteUrl") || connection.searchConsoleSite
    || sites[0]?.siteUrl || null;
  if (!siteUrl) {
    return {
      configured: true, connected: true, siteUrl: null, sites,
      queries: [], pages: [], totals: null,
      message: "The connected Google account has no Search Console sites. Add the site in Search Console with that account, then reload.",
    };
  }
  if (sites.length && !sites.some((site) => site.siteUrl === siteUrl)) {
    throw new ApiError(403, "forbidden",
      "The connected Google account cannot read that Search Console site.");
  }
  const startDate = isoDaysAgo(days);
  const endDate = isoDaysAgo(0);
  const [queries, pages, totalsRows] = await Promise.all([
    querySearchConsole({
      token, siteUrl, startDate, endDate, dimensions: ["query"], rowLimit: 100,
    }),
    querySearchConsole({
      token, siteUrl, startDate, endDate, dimensions: ["page"], rowLimit: 100,
    }),
    querySearchConsole({
      token, siteUrl, startDate, endDate, dimensions: [], rowLimit: 1,
    }).catch((error) => { console.error("Search Console totals failed", error); return []; }),
  ]);
  const totals = totalsRows[0]
    ? {
      clicks: totalsRows[0].clicks, impressions: totalsRows[0].impressions,
      ctr: totalsRows[0].ctr, position: totalsRows[0].position,
    }
    : {
      clicks: queries.reduce((sum, row) => sum + row.clicks, 0),
      impressions: queries.reduce((sum, row) => sum + row.impressions, 0),
      ctr: 0, position: 0,
    };
  return {
    configured: true, connected: true, siteUrl, sites,
    startDate, endDate, days, queries, pages, totals,
  };
}, { share: false });
