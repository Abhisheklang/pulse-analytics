import { websiteRoute } from "@/server/route";
import { ApiError } from "@/server/errors";
import {
  fetchAdsCampaigns, googleAccessToken, googleConfig, listAdsCustomers,
  loadGoogleConnection,
} from "@/server/google";

// Google Ads campaign reporting for one website over its Google
// connection. Needs the adwords scope (granted at connect time) and a
// developer token from a manager account. Each missing credential is
// returned as a named setup step, not an empty screen. Share links
// never reach this.
export const GET = websiteRoute(async ({ websiteId, query, user }) => {
  if (user.authVia !== "session") {
    throw new ApiError(403, "forbidden",
      "API keys cannot read connected Google data. Sign in instead.");
  }
  const config = googleConfig();
  if (!config.configured) {
    return {
      configured: false, connected: false, developerTokenSet: false,
      customers: [], customerId: null, campaigns: [], totals: null,
      message: "Google is not configured on this install. An admin sets GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, then this screen connects to Google Ads.",
    };
  }
  const connection = await loadGoogleConnection(websiteId);
  if (!connection) {
    return {
      configured: true, connected: false,
      developerTokenSet: Boolean(config.adsDeveloperToken),
      customers: [], customerId: null, campaigns: [], totals: null,
      message: "Connect Google on the import screen to read Google Ads campaigns for this website.",
    };
  }
  if (!config.adsDeveloperToken) {
    return {
      configured: true, connected: true, developerTokenSet: false,
      customers: [], customerId: connection.adsCustomerId || null,
      campaigns: [], totals: null,
      message: "Google Ads needs a developer token. Create one in a Google Ads manager account under Tools, API Center, set GOOGLE_ADS_DEVELOPER_TOKEN, and restart Pulse.",
    };
  }
  const days = Math.min(Math.max(Number(query.get("days")) || 30, 1), 365);
  const { token } = await googleAccessToken(websiteId);
  const customers = await listAdsCustomers(token);
  const customerId = query.get("customerId") || connection.adsCustomerId
    || customers[0]?.customerId || null;
  if (!customerId) {
    return {
      configured: true, connected: true, developerTokenSet: true,
      customers, customerId: null, campaigns: [], totals: null,
      message: "The connected Google account cannot access any Google Ads accounts.",
    };
  }
  if (customers.length
    && !customers.some((customer) => customer.customerId === customerId)) {
    throw new ApiError(403, "forbidden",
      "The connected Google account cannot read that Google Ads account.");
  }
  const campaigns = await fetchAdsCampaigns({ token, customerId, days });
  const totals = campaigns.reduce((sum, row) => ({
    impressions: sum.impressions + row.impressions,
    clicks: sum.clicks + row.clicks,
    costMicros: sum.costMicros + row.costMicros,
    conversions: sum.conversions + row.conversions,
  }), { impressions: 0, clicks: 0, costMicros: 0, conversions: 0 });
  return {
    configured: true, connected: true, developerTokenSet: true,
    customers, customerId, days, campaigns, totals,
  };
}, { share: false });
