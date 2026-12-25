"use client";
import {
  translate as pulseT, translateOptions as pulseOptions, getStoredLocale,
  localeNames, locales,
} from "../i18n";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Mail, RefreshCw, Trash2 } from "lucide-react";
import { Button, CustomSelect, Logo } from "@pulse/ui";
import { api } from "@/lib/api";

export type TeamInvite = {
  id: string; email: string; language?: string | null; role: string;
  teamId: string | null; teamName: string | null;
  websiteId: string | null; websiteName: string | null;
  status: string; expiresAt: string; createdAt: string;
};

const ROLE_OPTIONS = [
  { value: "team-member", label: "Member" },
  { value: "team-manager", label: "Manager" },
  { value: "team-owner", label: "Owner" },
  { value: "team-view-only", label: "View only, whole team" },
  { value: "guest", label: "Guest, one website only" },
];

const EXPIRY_OPTIONS = [
  { value: "1", label: "Link expires in 1 day" },
  { value: "7", label: "Link expires in 7 days" },
  { value: "30", label: "Link expires in 30 days" },
];

function roleLabel(role: string) {
  const label = ROLE_OPTIONS.find((option) => option.value === role)?.label;
  return label ? pulseT(label) : role;
}

function statusLabel(status: string) {
  const labels: Record<string, string> = {
    pending: "Pending", accepted: "Accepted",
    expired: "Expired", revoked: "Revoked",
  };
  return labels[status] ? pulseT(labels[status]) : status;
}

function mailNote(status: string) {
  if (status === "sent") return pulseT("Invitation email sent.");
  if (status === "suppressed") return pulseT("That address is on the suppression list, so no email was sent.");
  return pulseT("The invitation was saved, but the email could not be sent. Check the mail server under Operations, then resend.");
}

// Invite people by email to a team, or as a guest on one website. Pass
// teamId for team invites; pass websites to offer guest invites too.
export function TeamInvites({ teamId, websites }: {
  teamId?: string;
  websites?: { id: string; name: string }[];
}) {
  const [invites, setInvites] = useState<TeamInvite[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState(teamId ? "team-member" : "guest");
  const [websiteId, setWebsiteId] = useState(websites?.[0]?.id || "");
  const [expiry, setExpiry] = useState("7");
  const [inviteLanguage, setInviteLanguage] = useState("en");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const query = teamId ? `teamId=${teamId}` : websiteId ? `websiteId=${websiteId}` : "";
    if (!query) return;
    try {
      setInvites(await api<TeamInvite[]>(`/api/teams/invites?${query}`));
    } catch {
      setInvites([]);
    }
  }, [teamId, websiteId]);

  useEffect(() => { load(); }, [load]);

  const send = async () => {
    setError(""); setNote(""); setBusy(true);
    try {
      const result = await api<{ invite: TeamInvite; mailStatus: string }>(
        "/api/teams/invites",
        {
          method: "POST",
          body: JSON.stringify({
            email: email.trim(),
            role,
            teamId: teamId || null,
            websiteId: role === "guest" ? websiteId || null : null,
            expiresInDays: Number(expiry),
            language: inviteLanguage,
          }),
        },
      );
      setEmail("");
      setNote(mailNote(result.mailStatus));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not send the invitation"));
    } finally {
      setBusy(false);
    }
  };

  const resend = async (invite: TeamInvite) => {
    setError(""); setNote("");
    try {
      const result = await api<{ mailStatus: string }>(
        `/api/teams/invites/${invite.id}/resend`, { method: "POST" },
      );
      setNote(mailNote(result.mailStatus));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not resend the invitation"));
    }
  };

  const revoke = async (invite: TeamInvite) => {
    setError(""); setNote("");
    try {
      await api(`/api/teams/invites/${invite.id}`, { method: "DELETE" });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not revoke the invitation"));
    }
  };

  return (
    <div>
      {error && <p className="error-text" role="alert">{error}</p>}
      {note && <p className="muted" role="status">{note}</p>}
      {invites.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          {invites.map((invite) => (
            <div key={invite.id} style={{
              display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap",
              padding: "10px 0", borderBottom: "1px solid var(--border)",
            }}>
              <Mail size={16} />
              <span style={{ flex: 1, minWidth: 180 }}>
                <strong style={{ display: "block" }}>{invite.email}</strong>
                <span className="muted small">
                  {roleLabel(invite.role)}
                  {invite.websiteName ? ` · ${invite.websiteName}` : ""}
                  {" · "}{statusLabel(invite.status)}
                  {invite.status === "pending"
                    ? pulseT(" · expires {0}", [new Date(invite.expiresAt).toLocaleDateString(getStoredLocale())]) : ""}
                </span>
              </span>
              {(invite.status === "pending" || invite.status === "expired") && (
                <>
                  <Button variant="outline" size="sm" onClick={() => resend(invite)}>
                    <RefreshCw size={14} />  {pulseT("Resend")}
</Button>
                  {invite.status === "pending" && (
                    <Button variant="quiet" size="sm" onClick={() => revoke(invite)}
                      aria-label={pulseT("Revoke invitation for {0}", [invite.email])}>
                      <Trash2 size={14} />
                    </Button>
                  )}
                </>
              )}
            </div>
          ))}
        </div>
      )}

      <h3 style={{ fontSize: 15, margin: "0 0 8px" }}> {pulseT("Invite by email")} </h3>
      <div className="field" style={{ marginBottom: 10 }}>
        <label htmlFor="invite-email"> {pulseT("Email address")} </label>
        <input id="invite-email" className="input" type="email" value={email}
          placeholder={pulseT("name@example.com")} autoComplete="email"
          onChange={(event) => setEmail(event.target.value)} />
      </div>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
        <CustomSelect label={pulseT("Invite role")} value={role} onChange={setRole}
          options={pulseOptions(teamId ? ROLE_OPTIONS : ROLE_OPTIONS.filter((o) => o.value === "guest"))} />
        {role === "guest" && websites && websites.length > 0 && (
          <CustomSelect label={pulseT("Guest website")} value={websiteId} onChange={setWebsiteId}
            options={websites.map((site) => ({
              value: site.id, label: pulseT("Website: {0}", [site.name]),
            }))} />
        )}
        <CustomSelect label={pulseT("Invite expiry")} value={expiry} onChange={setExpiry}
          options={pulseOptions(EXPIRY_OPTIONS)} />
        <CustomSelect label={pulseT("Invite email language")} value={inviteLanguage}
          onChange={setInviteLanguage}
          options={locales.map((code) => ({ value: code, label: localeNames[code] }))} />
      </div>
      <p className="muted small" style={{ marginBottom: 12 }}>
         {pulseT("A guest can view one website and nothing else in the team. Team roles can see every website, link, pixel and board in the team.")}
</p>
      <Button variant="primary" onClick={send} disabled={busy || !email.trim()}>
        <Mail size={16} />  {pulseT("Send invitation")}
</Button>
    </div>
  );
}

// Landing page for the link in the invitation email.
export function AcceptInvite({ token }: { token: string }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [busy, setBusy] = useState(false);

  const accept = async (withAccount: boolean) => {
    setError(""); setBusy(true);
    try {
      const result = await api<{
        createdAccount: boolean; role: string;
        teamName: string | null; websiteName: string | null;
      }>("/api/teams/invites/accept", {
        method: "POST",
        body: JSON.stringify(withAccount
          ? { token, username: username.trim(), password }
          : { token }),
      });
      setDone(result.role === "guest"
        ? pulseT("You can now view {0} in Pulse.", [result.websiteName || pulseT("the website")])
        : pulseT("You have joined {0} in Pulse.", [result.teamName || pulseT("the team")]));
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not accept the invitation"));
    } finally {
      setBusy(false);
    }
  };

  if (!token) {
    return (
      <div className="login-wrap">
        <div className="login-card" style={{ textAlign: "center" }}>
          <Logo size={40} />
          <h1 style={{ fontSize: 22 }}> {pulseT("This invitation link is incomplete")} </h1>
          <p className="muted"> {pulseT("Open the full link from the invitation email, or ask for a new invitation.")} </p>
          <Link prefetch={false} className="btn primary" href="/login"> {pulseT("Sign in to Pulse")} </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="login-wrap">
      <div className="login-card">
        <Logo size={40} />
        <h1 style={{ fontSize: 22 }}> {pulseT("Accept your invitation")} </h1>
        {done ? (
          <>
            <p className="muted" role="status">{done}</p>
            <Link prefetch={false} className="btn primary" href="/login"> {pulseT("Sign in to Pulse")} </Link>
          </>
        ) : (
          <>
            <p className="muted">
               {pulseT("Already have a Pulse account? Sign in first, then open this link again and accept. New here? Pick a username and password.")}
</p>
            {error && <p className="error-text" role="alert">{error}</p>}
            <div className="field" style={{ marginBottom: 10 }}>
              <label htmlFor="invite-username"> {pulseT("Username")} </label>
              <input id="invite-username" className="input" value={username}
                autoComplete="username"
                onChange={(event) => setUsername(event.target.value)} />
            </div>
            <div className="field" style={{ marginBottom: 14 }}>
              <label htmlFor="invite-password"> {pulseT("Password")} </label>
              <input id="invite-password" className="input" type="password" value={password}
                autoComplete="new-password"
                onChange={(event) => setPassword(event.target.value)} />
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Button variant="primary" disabled={busy} onClick={() => accept(true)}>
                 {pulseT("Create account and accept")}
</Button>
              <Button variant="outline" disabled={busy} onClick={() => accept(false)}>
                 {pulseT("I am signed in, accept")}
</Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
