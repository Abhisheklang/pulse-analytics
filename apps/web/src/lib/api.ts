import { getStoredLocale, translate, translateServerMessage } from "@/i18n";

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  // On public share pages the read-only share token rides along. It is never
  // sent from signed-in screens.
  const shareHeaders: Record<string, string> = {};
  if (typeof window !== "undefined" && (window.location.pathname.startsWith("/share/") || window.location.pathname.startsWith("/embed/"))) {
    const token = window.sessionStorage.getItem("pulse_share_token");
    const slug = window.sessionStorage.getItem("pulse_share_slug");
    if (token) shareHeaders["x-pulse-share-token"] = token;
    if (slug) shareHeaders["x-pulse-share-context"] = slug;
  }
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers: { "content-type": "application/json", ...shareHeaders, ...(init?.headers || {}) },
    });
  } catch {
    /* Network failure or server unreachable: status 0, distinct from
       an auth answer so callers do not treat it as signed out. */
    throw new ApiError(translateServerMessage("The server did not answer"), 0, "network");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(translateServerMessage(data?.error?.message || "Request failed"), res.status, data?.error?.code);
  return data as T;
}
export type Website = { id: string; name: string; domain: string | null; createdAt: string };
export type Me = { id: string; username: string; role: string; displayName: string | null; language?: string | null; passwordChangeRequired: boolean; twoFactorRequired?: boolean; twoFactorSetupRequired?: boolean; twoFactorEnabled?: boolean };
export function formatNumber(value: number) { return value.toLocaleString(getStoredLocale()); }
export function formatDuration(seconds: number) {
  if (!seconds) return "0s";
  const m = Math.floor(seconds / 60); const s = Math.round(seconds % 60);
  return m ? `${m}m ${s}s` : `${s}s`;
}
export type TeamMember = {
  userId: string; username: string; displayName: string | null; role: string; createdAt: string;
};
export type Team = {
  id: string; name: string; logoUrl: string | null; accessCode: string | null;
  twoFactorRequired: boolean; createdAt: string; role: string | null;
  memberCount: number; websiteCount: number; linkCount: number; pixelCount: number;
  boardCount: number; members: TeamMember[]; owner: string | null;
};
export type TrackedLink = {
  id: string; name: string; url: string; slug: string;
  userId: string | null; teamId: string | null; createdAt: string;
};
export type TrackedPixel = {
  id: string; name: string; slug: string;
  userId: string | null; teamId: string | null; createdAt: string;
};
export type Board = {
  id: string; type: string; name: string; description: string | null;
  parameters: BoardLayout; userId: string | null; teamId: string | null; createdAt: string;
};
export type BoardWidget = {
  type: string; title?: string; description?: string;
  entityType?: "website" | "link" | "pixel"; entityId?: string;
  dimension?: string; text?: string;
};
export type BoardColumn = { id: string; width?: number; widget?: BoardWidget | null };
export type BoardRow = { id: string; columns: BoardColumn[] };
export type BoardLayout = { rows: BoardRow[] };
export type ShareLink = {
  id: string; entityId: string; name: string; shareType: number; slug: string;
  parameters: { allowFiltering?: boolean; theme?: string }; url: string;
  embedUrl?: string; hasPassword?: boolean; embeddable?: boolean;
  expiresAt: string | null; expired: boolean; createdAt: string;
};
export const TEAM_ROLE_OPTIONS = [
  { value: "team-owner", label: "Owner" },
  { value: "team-manager", label: "Manager" },
  { value: "team-member", label: "Member" },
  { value: "team-view-only", label: "View only" },
];
export function teamRoleLabel(role: string | null | undefined) {
  return translate(
    TEAM_ROLE_OPTIONS.find((r) => r.value === role)?.label || "Member");
}

/** Base path when rendering inside a public share page, else null. */
export function shareBasePath(): string | null {
  if (typeof window === "undefined") return null;
  const parts = window.location.pathname.split("/");
  return parts[1] === "share" && parts[2] ? `/share/${parts[2]}` : null;
}
export function sessionHref(websiteId: string, sessionId: string): string {
  const base = shareBasePath();
  return base ? `${base}/sessions/${sessionId}` : `/websites/${websiteId}/sessions/${sessionId}`;
}
