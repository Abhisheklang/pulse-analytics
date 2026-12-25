"use client";
import { translate as pulseT, translateOptions as pulseOptions, getStoredLocale } from "../i18n";
import { copyText, COPY_FAILED } from "./pulse-shared";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, LogOut, Plus, RefreshCw, Search, Trash2, UserPlus } from "lucide-react";
import { Button, CustomSelect, Dialog } from "@pulse/ui";
import {
  api, Board, Team, TEAM_ROLE_OPTIONS, teamRoleLabel, TrackedLink, TrackedPixel, Website,
} from "@/lib/api";
import { Toggle } from "@/components/Shares";
import { TeamInvites } from "@/components/TeamInvites";

const rank = (role: string | null | undefined) =>
  role === "team-owner" ? 4 : role === "team-manager" ? 3 : role === "team-member" ? 2 : role === "team-view-only" ? 1 : 0;

export function TeamsListPage() {
  const router = useRouter();
  const [teams, setTeams] = useState<Team[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [name, setName] = useState("");
  const [accessCode, setAccessCode] = useState("");

  const load = useCallback(async () => {
    try {
      setTeams(await api<Team[]>("/api/teams"));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load teams"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const visible = useMemo(() => teams.filter((team) =>
    team.name.toLowerCase().includes(search.toLowerCase())), [teams, search]);

  const create = async () => {
    setError("");
    try {
      const team = await api<Team>("/api/teams", { method: "POST", body: JSON.stringify({ name }) });
      router.push(`/teams/${team.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not create the team"));
    }
  };

  const join = async () => {
    setError("");
    try {
      const team = await api<Team>("/api/teams/join", {
        method: "POST", body: JSON.stringify({ accessCode }),
      });
      router.push(`/teams/${team.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not join that team"));
    }
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1> {pulseT("Teams")} </h1>
          <p> {pulseT("Share websites, links, pixels and boards with the people you work with.")} </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Button variant="outline" onClick={() => setJoinOpen(true)}> {pulseT("Join team")} </Button>
          <Button variant="primary" onClick={() => setCreateOpen(true)}><Plus size={16} />  {pulseT("Create team")} </Button>
        </div>
      </div>

      <div className="toolbar">
        <div className="grow" style={{ position: "relative" }}>
          <Search size={16} style={{ position: "absolute", left: 12, top: 11, color: "var(--muted)" }} />
          <input className="input" style={{ paddingLeft: 36 }} placeholder={pulseT("Search teams")}
            value={search} onChange={(e) => setSearch(e.target.value)} aria-label={pulseT("Search teams")} />
        </div>
      </div>

      {error && <p className="error-text" role="alert">{error}</p>}
      {loading ? <div className="card empty"> {pulseT("Loading teams")} </div>
        : !visible.length ? (
          <div className="card empty">
            {search ? <p> {pulseT("No teams match your search.")} </p> : (<>
            <p> {pulseT("No teams yet. Create one, or join with an access code.")} </p>
            <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
              <Button variant="outline" onClick={() => setJoinOpen(true)}> {pulseT("Join team")} </Button>
              <Button variant="primary" onClick={() => setCreateOpen(true)}><Plus size={16} />  {pulseT("Create team")} </Button>
            </div>
            </>)}
          </div>
        ) : (
          <div className="card table-wrap">
            <table className="data-table">
              <thead>
                <tr><th> {pulseT("Name")} </th><th> {pulseT("Owner")} </th><th> {pulseT("Your role")} </th><th className="num"> {pulseT("Members")} </th><th className="num"> {pulseT("Websites")} </th><th> {pulseT("Created")} </th></tr>
              </thead>
              <tbody>
                {visible.map((team) => (
                  <tr key={team.id}>
                    <td><Link prefetch={false} href={`/teams/${team.id}`}><strong>{team.name}</strong></Link></td>
                    <td className="muted">{team.owner || pulseT("Unknown")}</td>
                    <td className="muted">{teamRoleLabel(team.role)}</td>
                    <td className="num">{team.memberCount}</td>
                    <td className="num">{team.websiteCount}</td>
                    <td className="muted">{new Date(team.createdAt).toLocaleDateString(getStoredLocale())}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

      {createOpen && (
        <Dialog title={pulseT("Create team")} description={pulseT("You will be the team owner. An access code is created so others can join.")}
          onClose={() => setCreateOpen(false)}>
          <div className="field" style={{ marginBottom: 16 }}>
            <label htmlFor="team-name"> {pulseT("Team name")} </label>
            <input id="team-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button variant="outline" onClick={() => setCreateOpen(false)}> {pulseT("Cancel")} </Button>
            <Button variant="primary" onClick={create}> {pulseT("Create team")} </Button>
          </div>
        </Dialog>
      )}
      {joinOpen && (
        <Dialog title={pulseT("Join team")} description={pulseT("Enter the access code a team manager shared with you.")}
          onClose={() => setJoinOpen(false)}>
          <div className="field" style={{ marginBottom: 16 }}>
            <label htmlFor="join-code"> {pulseT("Access code")} </label>
            <input id="join-code" className="input" value={accessCode}
              onChange={(e) => setAccessCode(e.target.value)} />
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button variant="outline" onClick={() => setJoinOpen(false)}> {pulseT("Cancel")} </Button>
            <Button variant="primary" onClick={join}> {pulseT("Join team")} </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

export function TeamDetailPage({ teamId }: { teamId: string }) {
  const router = useRouter();
  const [team, setTeam] = useState<Team | null>(null);
  const [meId, setMeId] = useState("");
  const [websites, setWebsites] = useState<Website[]>([]);
  const [links, setLinks] = useState<TrackedLink[]>([]);
  const [pixels, setPixels] = useState<TrackedPixel[]>([]);
  const [boards, setBoards] = useState<Board[]>([]);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [copied, setCopied] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [username, setUsername] = useState("");
  const [newRole, setNewRole] = useState("team-member");
  const [confirm, setConfirm] = useState<null | { kind: "leave" | "delete" | "remove"; userId?: string; label: string }>(null);
  const [deleteText, setDeleteText] = useState("");

  const load = useCallback(async () => {
    try {
      const [teamData, me, siteList, linkList, pixelList, boardList] = await Promise.all([
        api<Team>(`/api/teams/${teamId}`),
        api<{ id: string }>("/api/me"),
        api<Website[]>(`/api/teams/${teamId}/websites`),
        api<TrackedLink[]>(`/api/teams/${teamId}/links`),
        api<TrackedPixel[]>(`/api/teams/${teamId}/pixels`),
        api<Board[]>(`/api/teams/${teamId}/boards`),
      ]);
      setTeam(teamData); setName(teamData.name); setMeId(me.id);
      setWebsites(siteList); setLinks(linkList); setPixels(pixelList); setBoards(boardList);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load this team"));
    }
  }, [teamId]);

  useEffect(() => { load(); }, [load]);

  const act = async (fn: () => Promise<unknown>, message: string) => {
    setError(""); setSaved("");
    try {
      await fn();
      setSaved(message);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("That did not work"));
    }
  };

  if (!team) {
    return (
      <>
        <div className="page-header"><div><h1> {pulseT("Team")} </h1></div></div>
        {error ? <div className="card empty"><p className="error-text">{error}</p></div>
          : <div className="card empty"> {pulseT("Loading team")} </div>}
      </>
    );
  }

  const myRank = rank(team.role);
  const canManage = myRank >= 3;
  const isOwner = myRank >= 4;

  return (
    <>
      <div className="page-header">
        <div>
          <h1>{team.name}</h1>
          <p> {pulseT("You are {0} in this team · {1} members", [teamRoleLabel(team.role), team.memberCount])} </p>
        </div>
        <Button variant="outline" onClick={() => setConfirm({ kind: "leave", label: team.name })}>
          <LogOut size={16} />  {pulseT("Leave team")}
</Button>
      </div>

      {error && <p className="error-text" role="alert">{error}</p>}
      {saved && <p className="small" style={{ color: "var(--success-text)" }}>{saved}</p>}

      {canManage && (
        <section className="card" style={{ marginBottom: 16 }}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Invitations")} </h2>
          <TeamInvites teamId={teamId} websites={websites} />
        </section>
      )}

      <div className="grid-2" style={{ marginBottom: 16 }}>
        <section className="card">
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Team settings")} </h2>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="team-edit-name"> {pulseT("Name")} </label>
            <input id="team-edit-name" className="input" value={name} disabled={!canManage}
              onChange={(e) => setName(e.target.value)} />
          </div>
          {canManage && (
            <Button variant="primary" onClick={() => act(
              () => api(`/api/teams/${teamId}`, { method: "POST", body: JSON.stringify({ name }) }),
              pulseT("Team name saved."),
            )}> {pulseT("Save name")} </Button>
          )}
          <div style={{ marginTop: 18 }}>
            <div className="eyebrow"> {pulseT("Access code")} </div>
            {team.accessCode ? (
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 6 }}>
                <code style={{ background: "var(--sunken)", padding: "6px 10px", borderRadius: 10 }}>{team.accessCode}</code>
                <Button variant="outline" size="sm" onClick={async () => {
                  if (await copyText(team.accessCode || "")) { setCopied(true); setError(""); }
                  else { setCopied(false); setError(COPY_FAILED); }
                }}>
                  {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? pulseT("Copied") : pulseT("Copy")}
                </Button>
                {canManage && (
                  <>
                    <Button variant="quiet" size="sm" onClick={() => act(
                      () => api(`/api/teams/${teamId}`, { method: "POST", body: JSON.stringify({ regenerateAccessCode: true }) }),
                      pulseT("New access code created. The old code no longer works."),
                    )}><RefreshCw size={14} />  {pulseT("Regenerate")} </Button>
                    <Button variant="quiet" size="sm" onClick={() => act(
                      () => api(`/api/teams/${teamId}`, { method: "POST", body: JSON.stringify({ accessCode: null }) }),
                      pulseT("Access code removed. Joining by code is off."),
                    )}> {pulseT("Turn off")} </Button>
                  </>
                )}
              </div>
            ) : (
              <div style={{ marginTop: 6 }}>
                <p className="muted small"> {pulseT("Joining by access code is off.")} </p>
                {canManage && (
                  <Button variant="outline" size="sm" onClick={() => act(
                    () => api(`/api/teams/${teamId}`, { method: "POST", body: JSON.stringify({ regenerateAccessCode: true }) }),
                    pulseT("Access code created."),
                  )}> {pulseT("Create access code")} </Button>
                )}
              </div>
            )}
            <p className="muted small"> {pulseT("Anyone with the code can join as a member.")} </p>
          </div>
          <div style={{ marginTop: 14 }}>
            <Toggle checked={team.twoFactorRequired} label={pulseT("Require two-factor sign-in for members")}
              onChange={(value) => {
                if (!canManage) return;
                act(
                  () => api(`/api/teams/${teamId}`, { method: "POST", body: JSON.stringify({ twoFactorRequired: value }) }),
                  value ? pulseT("Two-factor sign-in is now required for this team.") : pulseT("Two-factor requirement removed."),
                );
              }} />
            {!canManage && <p className="muted small"> {pulseT("Only managers and owners can change team settings.")} </p>}
          </div>
          {isOwner && (
            <div style={{ borderTop: "1px solid var(--border)", marginTop: 20, paddingTop: 16 }}>
              <Button variant="danger" onClick={() => { setDeleteText(""); setConfirm({ kind: "delete", label: team.name }); }}>
                <Trash2 size={16} />  {pulseT("Delete team")}
</Button>
            </div>
          )}
        </section>

        <section className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ fontSize: 16, margin: 0 }}> {pulseT("Members")} </h2>
            {canManage && (
              <Button variant="primary" size="sm" onClick={() => setAddOpen(true)}>
                <UserPlus size={14} />  {pulseT("Add member")}
</Button>
            )}
          </div>
          <div className="table-wrap">
            <table className="data-table" style={{ minWidth: 0 }}>
              <thead><tr><th> {pulseT("Member")} </th><th> {pulseT("Role")} </th><th /></tr></thead>
              <tbody>
                {team.members.map((member) => (
                  <tr key={member.userId}>
                    <td>
                      <strong>{member.displayName || member.username}</strong>
                      <span className="muted small" style={{ display: "block" }}>
                        {member.username}{member.userId === meId ? pulseT(" · you") : ""}
                      </span>
                    </td>
                    <td>
                      {canManage && member.userId !== meId && rank(member.role) < myRank ? (
                        <CustomSelect label={pulseT("Role for {0}", [member.username])} value={member.role}
                          onChange={(role) => act(
                            () => api(`/api/teams/${teamId}/users/${member.userId}`, {
                              method: "POST", body: JSON.stringify({ role }),
                            }),
                            pulseT("{0} is now {1}.", [member.username, teamRoleLabel(role)]),
                          )}
                          options={pulseOptions(TEAM_ROLE_OPTIONS.filter((o) => rank(o.value) <= myRank))} />
                      ) : <span className="muted">{teamRoleLabel(member.role)}</span>}
                    </td>
                    <td>
                      {canManage && member.userId !== meId && rank(member.role) < myRank && (
                        <Button variant="quiet" size="sm" aria-label={pulseT("Remove {0}", [member.username])}
                          onClick={() => setConfirm({ kind: "remove", userId: member.userId, label: member.username })}>
                          <Trash2 size={14} />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">
             {pulseT("Owners can do everything. Managers edit the team and its members. Members create and edit team websites, links, pixels and boards. View-only members can look, but change nothing.")}
</p>
        </section>
      </div>

      <div className="grid-2">
        <section className="card">
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Team websites")} </h2>
          {!websites.length ? <p className="muted"> {pulseT("No team websites yet. Add one from the websites page and pick this team as owner, or transfer a website into the team.")} </p>
            : websites.map((site) => (
              <p key={site.id} style={{ margin: "8px 0" }}>
                <Link prefetch={false} href={`/websites/${site.id}`}><strong>{site.name}</strong></Link>
                <span className="muted small"> · {site.domain || pulseT("no domain")}</span>
              </p>
            ))}
        </section>
        <section className="card">
          <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Team links, pixels and boards")} </h2>
          {[...links.map((l) => ({ id: l.id, name: l.name, href: `/links/${l.id}`, kind: "Link" })),
            ...pixels.map((p) => ({ id: p.id, name: p.name, href: `/pixels/${p.id}`, kind: "Pixel" })),
            ...boards.map((b) => ({ id: b.id, name: b.name, href: `/boards/${b.id}`, kind: "Board" })),
          ].map((item) => (
            <p key={`${item.kind}-${item.id}`} style={{ margin: "8px 0" }}>
              <Link prefetch={false} href={item.href}><strong>{item.name}</strong></Link>
              <span className="muted small"> · {pulseT(item.kind)}</span>
            </p>
          ))}
          {!links.length && !pixels.length && !boards.length && (
            <p className="muted"> {pulseT("Nothing here yet. Create a link, pixel or board and pick this team as owner.")} </p>
          )}
        </section>
      </div>

      {addOpen && (
        <Dialog title={pulseT("Add member")} description={pulseT("The person needs a Pulse account with this username.")}
          onClose={() => setAddOpen(false)}>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="member-username"> {pulseT("Username")} </label>
            <input id="member-username" className="input" value={username}
              onChange={(e) => setUsername(e.target.value)} />
          </div>
          <div className="field" style={{ marginBottom: 16 }}>
            <span className="field-label"> {pulseT("Role")} </span>
            <CustomSelect label={pulseT("Member role")} value={newRole} onChange={setNewRole}
              options={pulseOptions(TEAM_ROLE_OPTIONS.filter((o) => rank(o.value) <= myRank))} />
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button variant="outline" onClick={() => setAddOpen(false)}> {pulseT("Cancel")} </Button>
            <Button variant="primary" onClick={async () => {
              await act(
                () => api(`/api/teams/${teamId}/users`, {
                  method: "POST", body: JSON.stringify({ username, role: newRole }),
                }),
                pulseT("{0} added to the team.", [username]),
              );
              setAddOpen(false); setUsername("");
            }}> {pulseT("Add member")} </Button>
          </div>
        </Dialog>
      )}

      {confirm && (
        <Dialog
          title={confirm.kind === "delete" ? pulseT("Delete {0}?", [confirm.label])
            : confirm.kind === "leave" ? pulseT("Leave {0}?", [confirm.label])
            : pulseT("Remove {0}?", [confirm.label])}
          description={confirm.kind === "delete"
            ? pulseT("The team will be deleted. Its websites, links, pixels and boards will no longer be reachable through the team.")
            : confirm.kind === "leave"
              ? pulseT("You will lose access to this team's websites, links, pixels and boards.")
              : pulseT("They will lose access to this team's websites, links, pixels and boards.")}
          onClose={() => setConfirm(null)}>
          {confirm.kind === "delete" && (
            <div className="field" style={{ marginBottom: 16 }}>
              <label htmlFor="delete-confirm"> {pulseT("Type the team name to confirm")} </label>
              <input id="delete-confirm" className="input" value={deleteText}
                onChange={(e) => setDeleteText(e.target.value)} />
            </div>
          )}
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button variant="outline" onClick={() => setConfirm(null)}> {pulseT("Cancel")} </Button>
            <Button variant="danger"
              disabled={confirm.kind === "delete" && deleteText !== team.name}
              onClick={async () => {
                setError("");
                try {
                  if (confirm.kind === "delete") {
                    await api(`/api/teams/${teamId}`, { method: "DELETE" });
                    router.push("/teams");
                  } else if (confirm.kind === "leave") {
                    await api(`/api/teams/${teamId}/users/${meId}`, { method: "DELETE" });
                    router.push("/teams");
                  } else {
                    await api(`/api/teams/${teamId}/users/${confirm.userId}`, { method: "DELETE" });
                    setConfirm(null);
                    load();
                  }
                } catch (err) {
                  setError(err instanceof Error ? err.message : pulseT("That did not work"));
                  setConfirm(null);
                }
              }}>
              {confirm.kind === "delete" ? pulseT("Delete team") : confirm.kind === "leave" ? pulseT("Leave team") : pulseT("Remove member")}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
