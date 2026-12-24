// Pure authorization policy helpers, kept free of database imports so
// they can be unit tested directly. server/auth re-exports them.

export type ApiKeyScope = "read" | "write";

// A read-only key may use safe methods on analytics surfaces. Operator
// surfaces stay closed even on GET: they carry tokens, delivery targets,
// share slugs, exports or visitor-level privacy data. Ask Pulse is the one
// query that arrives as POST, so it is allowed by name.
//
// A write key keeps data and website-configuration rights, but operator
// surfaces are session-only for every key: ownership transfer, team
// membership and roles, privacy export and erase, deploy tokens, share
// management, webhooks, alerts, reports, status page, uptime, imports,
// exports, account credentials and admin. A leaked write key from CI
// must not become persistent ownership or a new credential.
const READ_KEY_CLOSED = [
  /\/api\/admin(\/|$)/,
  /\/api\/pulse\/(settings|scheduler|audit)(\/|$)/,
  /\/api\/pulse\/websites\/[^/]+\/(privacy|import|exports|webhooks|deploy-token|alerts|reports|status-page|uptime)(\/|$)/,
  /\/api\/websites\/[^/]+\/(export|shares|shields|transfer)(\/|$)/,
  /\/(links|pixels|boards)\/[^/]+\/shares(\/|$)/,
  /\/api\/users(\/|$)/,
  /\/api\/teams(\/|$)/,
  /\/api\/share\/id(\/|$)/,
];

// Closed to write keys at any method.
const WRITE_KEY_CLOSED = [
  /\/api\/admin(\/|$)/,
  /\/api\/users(\/|$)/,
  /\/api\/2fa(\/|$)/,
  /\/api\/google(\/|$)/,
  /\/api\/me\/(password|api-keys)(\/|$)/,
  /\/api\/pulse\/(settings|scheduler|audit)(\/|$)/,
  /\/api\/pulse\/websites\/[^/]+\/(privacy|deploy-token)(\/|$)/,
  /\/api\/websites\/[^/]+\/transfer(\/|$)/,
  /\/api\/share\/id(\/|$)/,
];

// Closed to write keys for changes; reads keep working where the read
// list above does not already close them.
const WRITE_KEY_CLOSED_MUTATIONS = [
  /\/api\/teams(\/|$)/,
  /\/api\/pulse\/websites\/[^/]+\/(import|exports|webhooks|alerts|reports|status-page|uptime)(\/|$)/,
  /\/api\/websites\/[^/]+\/(shares|shields|reset)(\/|$)/,
  /\/(links|pixels|boards)\/[^/]+\/shares(\/|$)/,
];

export function apiKeyScopeViolation(
  method: string, pathname: string, scope: ApiKeyScope | null | undefined,
): string | null {
  if (scope === "read") {
    if (READ_KEY_CLOSED.some((pattern) => pattern.test(pathname))) {
      return "This read-only API key cannot open operator surfaces. Use a read and write key, or sign in.";
    }
    if (["GET", "HEAD", "OPTIONS"].includes(method)) return null;
    if (method === "POST" && /\/api\/pulse\/websites\/[^/]+\/ask$/.test(pathname)) return null;
    return "This API key is read-only. Create a read and write key for changes.";
  }
  if (scope === "write") {
    if (WRITE_KEY_CLOSED.some((pattern) => pattern.test(pathname))) {
      return "API keys cannot be used here. Sign in with your account instead.";
    }
    if (!["GET", "HEAD", "OPTIONS"].includes(method)
      && WRITE_KEY_CLOSED_MUTATIONS.some((pattern) => pattern.test(pathname))) {
      return "API keys cannot be used here. Sign in with your account instead.";
    }
    if (method === "DELETE" && /^\/api\/websites\/[^/]+$/.test(pathname)) {
      return "API keys cannot delete a website. Sign in with your account instead.";
    }
  }
  return null;
}


export function boardWidgetEntityIds(parameters: unknown) {
  const ids = { website: new Set<string>(), link: new Set<string>(), pixel: new Set<string>() };
  const rows = (parameters as { rows?: unknown })?.rows;
  if (!Array.isArray(rows)) return ids;
  for (const row of rows as { columns?: unknown }[]) {
    if (!Array.isArray(row?.columns)) continue;
    for (const column of row.columns as { widget?: { entityType?: string; entityId?: string } }[]) {
      const widget = column?.widget;
      if (!widget?.entityId) continue;
      if (widget.entityType === "website") ids.website.add(widget.entityId);
      if (widget.entityType === "link") ids.link.add(widget.entityId);
      if (widget.entityType === "pixel") ids.pixel.add(widget.entityId);
    }
  }
  return ids;
}


export function loginPairLimit(ip: string) {
  return ip === "127.0.0.1" || ip === "unknown" || ip === "::1" ? 100 : 20;
}

