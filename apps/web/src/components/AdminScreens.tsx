"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Plus, ShieldCheck, Trash2 } from "lucide-react";
import { Button, CustomSelect, Dialog } from "@pulse/ui";
import { api } from "@/lib/api";
import { PageHead, Notice, fmtDate, tabListKeyDown } from "./pulse-shared";
import { LoadError } from "./Reports";
import { Toggle } from "./Shares";
import { EmailLogAdmin } from "./EmailLogAdmin";

export type AdminUser = {
  id: string; username: string; role: string; displayName: string | null;
  twoFactorRequired: boolean; twoFactorEnabled?: boolean;
  passwordChangeRequired: boolean; createdAt: string;
  websiteCount: number; teamCount: number;
};

const ROLE_OPTIONS = [
  { value: "user", label: "User" },
  { value: "view-only", label: "View only" },
  { value: "admin", label: "Admin" },
];
export const roleLabel = (role: string) =>
  role === "admin" ? "Admin" : role === "view-only" ? "View only" : "User";

export function AdminUsersView() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("user");
  const [deleting, setDeleting] = useState<AdminUser | null>(null);

  const load = useCallback(async (term = search) => {
    try {
      const data = await api<{ data: AdminUser[]; total: number }>(
        `/api/admin/users${term ? `?search=${encodeURIComponent(term)}` : ""}`);
      setUsers(data.data); setTotal(data.total); setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load users");
    }
  }, [search]);
  useEffect(() => { load(""); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const create = async () => {
    setError("");
    try {
      await api("/api/users", {
        method: "POST",
        body: JSON.stringify({ username: username.trim(), password, role }),
      });
      setCreateOpen(false); setUsername(""); setPassword(""); setRole("user");
      setNotice(`User ${username.trim().toLowerCase()} created.`);
      load("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the user");
    }
  };

  return (
    <>
      <PageHead title="Users"
        description="Every account on this install. Admins manage accounts, roles and two-factor requirements here."
        actions={(
          <Button variant="primary" onClick={() => setCreateOpen(true)}>
            <Plus size={16} /> Create user
          </Button>
        )} />
      <LoadError error={error} onRetry={() => load("")} />
      <Notice text={notice} />
      <div className="toolbar">
        <div className="field grow">
          <label htmlFor="admin-user-search">Search users</label>
          <input id="admin-user-search" className="input" value={search}
            placeholder="Username or display name"
            onChange={(event) => { setSearch(event.target.value); load(event.target.value); }} />
        </div>
        <span className="muted small">{total} account{total === 1 ? "" : "s"}</span>
      </div>
      <section className="card" aria-label="Users">
        {users.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Username</th><th>Role</th><th>Websites</th><th>Teams</th>
                  <th>Two-factor</th><th>Created</th><th />
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.id}>
                    <td>
                      <Link href={`/admin/users/${user.id}`} style={{ fontWeight: 700 }}>
                        {user.username}
                      </Link>
                      {user.displayName && <div className="muted small">{user.displayName}</div>}
                    </td>
                    <td>{roleLabel(user.role)}</td>
                    <td>{user.websiteCount}</td>
                    <td>{user.teamCount}</td>
                    <td>{user.twoFactorEnabled ? "On" : user.twoFactorRequired ? "Required, not set up" : "Off"}</td>
                    <td>{fmtDate(user.createdAt)}</td>
                    <td>
                      <div style={{ display: "flex", gap: 6 }}>
                        <Link className="btn outline sm" href={`/admin/users/${user.id}`}>Edit</Link>
                        <Button variant="quiet" size="sm" onClick={() => setDeleting(user)}>
                          <Trash2 size={14} /> Delete
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="empty">No users match.</div>}
      </section>

      {createOpen && (
        <Dialog title="Create user" onClose={() => setCreateOpen(false)}>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="new-username">Username</label>
            <input id="new-username" className="input" value={username} autoComplete="off"
              placeholder="letters, numbers, dots and dashes"
              onChange={(event) => setUsername(event.target.value)} />
          </div>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="new-user-password">Password</label>
            <input id="new-user-password" className="input" type="password" autoComplete="new-password"
              value={password} onChange={(event) => setPassword(event.target.value)} />
            <p className="muted small">At least 8 characters. Share it with the user through a safe channel.</p>
          </div>
          <div className="field" style={{ marginBottom: 14 }}>
            <span className="field-label">Role</span>
            <CustomSelect label="Role" value={role} options={ROLE_OPTIONS} onChange={setRole} />
          </div>
          {error && <p className="error-text" role="alert">{error}</p>}
          <Button variant="primary" disabled={!username.trim() || password.length < 8} onClick={create}>
            Create user
          </Button>
        </Dialog>
      )}
      {deleting && (
        <Dialog title="Delete this user?"
          description={`${deleting.username} will no longer be able to sign in. Their API keys and two-factor setup are removed. Websites they own stay in Pulse for an admin to transfer.`}
          onClose={() => setDeleting(null)}>
          <div style={{ display: "flex", gap: 8 }}>
            <Button variant="danger" onClick={async () => {
              try {
                await api(`/api/users/${deleting.id}`, { method: "DELETE" });
                setNotice(`User ${deleting.username} deleted.`);
                setDeleting(null);
                load("");
              } catch (err) {
                setError(err instanceof Error ? err.message : "Could not delete the user");
                setDeleting(null);
              }
            }}>Delete user</Button>
            <Button variant="quiet" onClick={() => setDeleting(null)}>Keep user</Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

type UserTeam = { teamId: string; name: string; role: string; twoFactorRequired: boolean; joinedAt: string };
type UserSite = { id: string; name: string; domain: string | null; createdAt: string };
type UserTwoFactor = {
  enabled: boolean; required: boolean; requiredBy: string[];
  accountRequired: boolean; backupCodesLeft: number; confirmedAt: string | null;
};

export function AdminUserDetailView({ userId }: { userId: string }) {
  const router = useRouter();
  const [user, setUser] = useState<AdminUser | null>(null);
  const [tab, setTab] = useState("details");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [role, setRole] = useState("user");
  const [password, setPassword] = useState("");
  const [sites, setSites] = useState<UserSite[]>([]);
  const [teams, setTeams] = useState<UserTeam[]>([]);
  const [twoFactor, setTwoFactor] = useState<UserTwoFactor | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [resetOpen, setResetOpen] = useState(false);
  const [resetText, setResetText] = useState("");

  const load = useCallback(async () => {
    try {
      const [detail, siteList, teamList, security] = await Promise.all([
        api<AdminUser>(`/api/users/${userId}`),
        api<UserSite[]>(`/api/users/${userId}/websites`),
        api<UserTeam[]>(`/api/users/${userId}/teams`),
        api<UserTwoFactor>(`/api/admin/users/${userId}/2fa`),
      ]);
      setUser(detail); setUsername(detail.username);
      setDisplayName(detail.displayName || ""); setRole(detail.role);
      setSites(siteList); setTeams(teamList); setTwoFactor(security);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load this user");
    }
  }, [userId]);
  useEffect(() => { load(); }, [load]);

  const act = async (fn: () => Promise<unknown>, message: string) => {
    setError(""); setNotice("");
    try {
      await fn();
      setNotice(message);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That did not work");
    }
  };

  if (!user) {
    return (
      <>
        <PageHead title="User" description="Account details, websites and security." />
        <LoadError error={error} onRetry={load} />
        {!error && <div className="card empty">Loading user</div>}
      </>
    );
  }

  return (
    <>
      <PageHead title={user.username}
        description={`${roleLabel(user.role)} account, created ${fmtDate(user.createdAt)}.`}
        actions={<Link className="btn outline" href="/admin/users">All users</Link>} />
      <LoadError error={error} onRetry={load} />
      <Notice text={notice} />
      <div className="tabs" role="tablist" aria-label="User sections" style={{ marginBottom: 16 }} onKeyDown={tabListKeyDown}>
        {[
          ["details", "Details"], ["websites", "Websites"], ["teams", "Teams"],
          ["security", "Security"],
        ].map(([value, label]) => (
          <button key={value} type="button" role="tab" aria-selected={tab === value}
            className={`tab ${tab === value ? "active" : ""}`}
            onClick={() => setTab(value)}>{label}</button>
        ))}
      </div>

      {tab === "details" && (
        <section className="card" aria-label="User details" style={{ maxWidth: 760 }}>
          <div className="grid-2" style={{ marginBottom: 12 }}>
            <div className="field">
              <label htmlFor="edit-username">Username</label>
              <input id="edit-username" className="input" value={username}
                onChange={(event) => setUsername(event.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="edit-display">Display name</label>
              <input id="edit-display" className="input" value={displayName}
                onChange={(event) => setDisplayName(event.target.value)} />
            </div>
          </div>
          <div className="grid-2" style={{ marginBottom: 14 }}>
            <div className="field">
              <span className="field-label">Role</span>
              <CustomSelect label="Role" value={role} options={ROLE_OPTIONS} onChange={setRole} />
            </div>
            <div className="field">
              <label htmlFor="edit-password">New password</label>
              <input id="edit-password" className="input" type="password" autoComplete="new-password"
                placeholder="Leave empty to keep the current one"
                value={password} onChange={(event) => setPassword(event.target.value)} />
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Button variant="primary" onClick={() => act(
              () => api(`/api/users/${userId}`, {
                method: "POST",
                body: JSON.stringify({
                  username: username.trim(), displayName: displayName.trim() || null,
                  role, ...(password ? { password } : {}),
                }),
              }),
              "User saved.",
            ).then(() => setPassword(""))}>Save user</Button>
            <Button variant="danger" onClick={async () => {
              try {
                await api(`/api/users/${userId}`, { method: "DELETE" });
                router.push("/admin/users");
              } catch (err) {
                setError(err instanceof Error ? err.message : "Could not delete the user");
              }
            }}>Delete user</Button>
          </div>
          <p className="muted small">
            Setting a new password signs out the user everywhere. The last
            admin account cannot be demoted or deleted.
          </p>
        </section>
      )}

      {tab === "websites" && (
        <section className="card" aria-label="User websites">
          {sites.length ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Website</th><th>Domain</th><th>Added</th><th /></tr></thead>
                <tbody>
                  {sites.map((site) => (
                    <tr key={site.id}>
                      <td><strong>{site.name}</strong></td>
                      <td>{site.domain || "Not set"}</td>
                      <td>{fmtDate(site.createdAt)}</td>
                      <td><Link className="btn outline sm" href={`/admin/websites/${site.id}`}>Settings</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <div className="empty">This user does not own any websites personally.</div>}
        </section>
      )}

      {tab === "teams" && (
        <section className="card" aria-label="User teams">
          {teams.length ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Team</th><th>Role</th><th>Two-factor</th><th>Joined</th><th /></tr></thead>
                <tbody>
                  {teams.map((team) => (
                    <tr key={team.teamId}>
                      <td><strong>{team.name}</strong></td>
                      <td>{team.role.replace("team-", "").replace("-", " ")}</td>
                      <td>{team.twoFactorRequired ? "Required" : "Not required"}</td>
                      <td>{fmtDate(team.joinedAt)}</td>
                      <td><Link className="btn outline sm" href={`/admin/teams/${team.teamId}`}>Manage</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <div className="empty">This user is not in any team.</div>}
        </section>
      )}

      {tab === "security" && twoFactor && (
        <section className="card" aria-label="User security" style={{ maxWidth: 760 }}>
          <h2 style={{ fontSize: 16, marginTop: 0, display: "flex", gap: 8, alignItems: "center" }}>
            <ShieldCheck size={18} /> Two-factor sign-in
          </h2>
          <p style={{ marginTop: 0 }}>
            {twoFactor.enabled
              ? <><strong>On</strong> <span className="muted">since {twoFactor.confirmedAt ? fmtDate(twoFactor.confirmedAt) : "setup"}. {twoFactor.backupCodesLeft} backup codes left.</span></>
              : <><strong>Not set up.</strong> <span className="muted">This user signs in with a password only.</span></>}
          </p>
          {twoFactor.required && (
            <p className="small">Required by {twoFactor.requiredBy.join(", ")}.</p>
          )}
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center" }}>
            <Toggle checked={twoFactor.accountRequired}
              label="Require two-factor for this user"
              onChange={(value) => act(
                () => api(`/api/admin/users/${userId}/2fa`, {
                  method: "POST", body: JSON.stringify({ required: value }),
                }),
                value
                  ? "Two-factor sign-in is now required for this user."
                  : "Account requirement removed. Team and instance rules may still apply.",
              )} />
            {twoFactor.enabled && (
              <Button variant="danger" onClick={() => { setResetOpen(true); setResetText(""); }}>
                Reset two-factor setup
              </Button>
            )}
          </div>
          <p className="muted small">
            Resetting removes the authenticator secret and backup codes. Use
            it when the user has lost their device. They set it up again at
            next sign-in if a requirement still applies.
          </p>
        </section>
      )}

      {resetOpen && (
        <Dialog title="Reset two-factor setup?"
          description={`Type the username, ${user.username}, to confirm. Their authenticator and backup codes stop working.`}
          onClose={() => setResetOpen(false)}>
          <div className="field" style={{ marginBottom: 14 }}>
            <label htmlFor="reset-confirm">Username</label>
            <input id="reset-confirm" className="input" value={resetText}
              onChange={(event) => setResetText(event.target.value)} />
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <Button variant="danger" disabled={resetText !== user.username} onClick={async () => {
              await act(
                () => api(`/api/admin/users/${userId}/2fa`, { method: "DELETE" }),
                "Two-factor setup reset.",
              );
              setResetOpen(false);
            }}>Reset setup</Button>
            <Button variant="quiet" onClick={() => setResetOpen(false)}>Cancel</Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

type AdminSite = {
  id: string; name: string; domain: string | null; createdAt: string;
  owner: { kind: string; id: string; name: string } | null;
};

export function AdminWebsitesView() {
  const [sites, setSites] = useState<AdminSite[]>([]);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [deleting, setDeleting] = useState<AdminSite | null>(null);
  const load = useCallback(async () => {
    try {
      setSites(await api<AdminSite[]>("/api/admin/websites"));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load websites");
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  const rows = sites.filter((site) =>
    `${site.name} ${site.domain || ""} ${site.owner?.name || ""}`
      .toLowerCase().includes(search.toLowerCase()));
  return (
    <>
      <PageHead title="Websites"
        description="Every website on this install, whoever owns it." />
      <LoadError error={error} onRetry={load} />
      <Notice text={notice} />
      <div className="toolbar">
        <div className="field grow">
          <label htmlFor="admin-site-search">Search websites</label>
          <input id="admin-site-search" className="input" value={search}
            placeholder="Name, domain or owner"
            onChange={(event) => setSearch(event.target.value)} />
        </div>
      </div>
      <section className="card" aria-label="All websites">
        {rows.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Website</th><th>Domain</th><th>Owner</th><th>Created</th><th /></tr></thead>
              <tbody>
                {rows.map((site) => (
                  <tr key={site.id}>
                    <td>
                      <Link href={`/admin/websites/${site.id}`} style={{ fontWeight: 700 }}>{site.name}</Link>
                    </td>
                    <td>{site.domain || "Not set"}</td>
                    <td>
                      {site.owner ? (
                        <Link style={{ textDecoration: "underline" }}
                          href={site.owner.kind === "team"
                            ? `/admin/teams/${site.owner.id}`
                            : `/admin/users/${site.owner.id}`}>
                          {site.owner.name}{site.owner.kind === "team" ? " (team)" : ""}
                        </Link>
                      ) : "No owner"}
                    </td>
                    <td>{fmtDate(site.createdAt)}</td>
                    <td>
                      <div style={{ display: "flex", gap: 6 }}>
                        <Link className="btn outline sm" href={`/admin/websites/${site.id}`}>Edit</Link>
                        <Button variant="quiet" size="sm" onClick={() => setDeleting(site)}>
                          <Trash2 size={14} /> Delete
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="empty">No websites match.</div>}
      </section>
      {deleting && (
        <Dialog title="Delete this website?"
          description={`${deleting.name} will be removed from Pulse for everyone. This cannot be undone from the app.`}
          onClose={() => setDeleting(null)}>
          <div style={{ display: "flex", gap: 8 }}>
            <Button variant="danger" onClick={async () => {
              try {
                await api(`/api/websites/${deleting.id}`, { method: "DELETE" });
                setNotice(`Website ${deleting.name} deleted.`);
                setDeleting(null);
                load();
              } catch (err) {
                setError(err instanceof Error ? err.message : "Could not delete the website");
                setDeleting(null);
              }
            }}>Delete website</Button>
            <Button variant="quiet" onClick={() => setDeleting(null)}>Keep website</Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

type AdminTeam = {
  id: string; name: string; twoFactorRequired: boolean;
  memberCount: number; websiteCount: number; owner: string | null; createdAt: string;
};

export function AdminTeamsView() {
  const router = useRouter();
  const [teams, setTeams] = useState<AdminTeam[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [deleting, setDeleting] = useState<AdminTeam | null>(null);
  const load = useCallback(async () => {
    try {
      setTeams(await api<AdminTeam[]>("/api/admin/teams"));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load teams");
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  return (
    <>
      <PageHead title="Teams"
        description="Every team on this install, with members, websites and two-factor policy."
        actions={(
          <Button variant="primary" onClick={() => setCreateOpen(true)}>
            <Plus size={16} /> Create team
          </Button>
        )} />
      <LoadError error={error} onRetry={load} />
      <Notice text={notice} />
      <section className="card" aria-label="All teams">
        {teams.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Team</th><th>Members</th><th>Websites</th><th>Owner</th>
                  <th>Two-factor</th><th>Created</th><th />
                </tr>
              </thead>
              <tbody>
                {teams.map((team) => (
                  <tr key={team.id}>
                    <td>
                      <Link href={`/admin/teams/${team.id}`} style={{ fontWeight: 700 }}>{team.name}</Link>
                    </td>
                    <td>{team.memberCount}</td>
                    <td>{team.websiteCount}</td>
                    <td>{team.owner || "No owner"}</td>
                    <td>{team.twoFactorRequired ? "Required" : "Not required"}</td>
                    <td>{fmtDate(team.createdAt)}</td>
                    <td>
                      <div style={{ display: "flex", gap: 6 }}>
                        <Link className="btn outline sm" href={`/admin/teams/${team.id}`}>Manage</Link>
                        <Button variant="quiet" size="sm" onClick={() => setDeleting(team)}>
                          <Trash2 size={14} /> Delete
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="empty">No teams yet.</div>}
      </section>
      {createOpen && (
        <Dialog title="Create team"
          description="You become the team owner. Add members and transfer websites from the team screen."
          onClose={() => setCreateOpen(false)}>
          <div className="field" style={{ marginBottom: 14 }}>
            <label htmlFor="admin-team-name">Team name</label>
            <input id="admin-team-name" className="input" value={name}
              onChange={(event) => setName(event.target.value)} />
          </div>
          {error && <p className="error-text" role="alert">{error}</p>}
          <Button variant="primary" disabled={!name.trim()} onClick={async () => {
            try {
              const team = await api<{ id: string }>("/api/teams", {
                method: "POST", body: JSON.stringify({ name: name.trim() }),
              });
              router.push(`/admin/teams/${team.id}`);
            } catch (err) {
              setError(err instanceof Error ? err.message : "Could not create the team");
            }
          }}>Create team</Button>
        </Dialog>
      )}
      {deleting && (
        <Dialog title="Delete this team?"
          description={`${deleting.name} and its memberships will be removed. Team websites stay in Pulse for an admin to transfer.`}
          onClose={() => setDeleting(null)}>
          <div style={{ display: "flex", gap: 8 }}>
            <Button variant="danger" onClick={async () => {
              try {
                await api(`/api/teams/${deleting.id}`, { method: "DELETE" });
                setNotice(`Team ${deleting.name} deleted.`);
                setDeleting(null);
                load();
              } catch (err) {
                setError(err instanceof Error ? err.message : "Could not delete the team");
                setDeleting(null);
              }
            }}>Delete team</Button>
            <Button variant="quiet" onClick={() => setDeleting(null)}>Keep team</Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

export function AdminSecurityView() {
  const [globalRequired, setGlobalRequired] = useState<boolean | null>(null);
  const [teams, setTeams] = useState<AdminTeam[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      const [status, teamList, userList] = await Promise.all([
        api<{ requiredBy: string[] }>("/api/2fa/status"),
        api<AdminTeam[]>("/api/admin/teams"),
        api<{ data: AdminUser[] }>("/api/admin/users?pageSize=100"),
      ]);
      setGlobalRequired(status.requiredBy.includes("the instance-wide policy"));
      setTeams(teamList);
      setUsers(userList.data);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load security policy");
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const act = async (fn: () => Promise<unknown>, message: string) => {
    setError(""); setNotice("");
    try {
      await fn();
      setNotice(message);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That did not work");
    }
  };

  const notEnrolled = users.filter((user) => !user.twoFactorEnabled);

  return (
    <>
      <PageHead title="Security"
        description="Two-factor sign-in policy for the whole install, per team and per user." />
      <LoadError error={error} onRetry={load} />
      <Notice text={notice} />
      <section className="card" aria-label="Instance policy" style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 16, marginTop: 0, display: "flex", gap: 8, alignItems: "center" }}>
          <ShieldCheck size={18} /> Instance-wide policy
        </h2>
        <p className="muted small">
          When this is on, everyone must set up two-factor sign-in. A user who
          has not enrolled yet gets a restricted session that only completes
          setup. Team and account requirements below work the same way for
          their members, and the strictest rule wins. Turning a requirement
          off here does not switch off a team or account requirement.
        </p>
        {globalRequired === null ? <div className="empty">Loading policy</div> : (
          <Toggle checked={globalRequired}
            label="Require two-factor sign-in for everyone"
            onChange={(value) => act(
              () => api("/api/admin/2fa/global", {
                method: "POST", body: JSON.stringify({ required: value }),
              }),
              value
                ? "Two-factor sign-in is now required for everyone."
                : "Instance-wide requirement removed.",
            )} />
        )}
        <p className="muted small">
          {users.filter((user) => user.twoFactorEnabled).length} of {users.length} accounts
          have two-factor sign-in on.
          {notEnrolled.length > 0 && ` Not set up: ${notEnrolled.map((user) => user.username).join(", ")}.`}
        </p>
      </section>

      <section className="card" aria-label="Team policy" style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Per team</h2>
        {teams.length ? teams.map((team) => (
          <div key={team.id} style={{
            display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center",
            padding: "10px 0", borderBottom: "1px solid var(--border)",
          }}>
            <div style={{ flex: 1, minWidth: 200 }}>
              <Link href={`/admin/teams/${team.id}`} style={{ fontWeight: 700 }}>{team.name}</Link>
              <div className="muted small">{team.memberCount} members</div>
            </div>
            <Toggle checked={team.twoFactorRequired}
              label={`Require two-factor for ${team.name}`}
              onChange={(value) => act(
                () => api(`/api/admin/teams/${team.id}/2fa`, {
                  method: "POST", body: JSON.stringify({ required: value }),
                }),
                value
                  ? `Two-factor sign-in is now required for ${team.name}.`
                  : `Requirement removed for ${team.name}.`,
              )} />
          </div>
        )) : <div className="empty">No teams yet.</div>}
      </section>

      <section className="card" aria-label="Email log" style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Email log and suppression</h2>
        <EmailLogAdmin />
      </section>

      <section className="card" aria-label="Account policy">
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Per user</h2>
        <p className="muted small">
          Open a user to require two-factor for that account, check their
          enrolment, or reset it after a lost device.
        </p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {users.map((user) => (
            <Link key={user.id} className="btn outline sm" href={`/admin/users/${user.id}`}>
              {user.username}{user.twoFactorEnabled ? " (on)" : user.twoFactorRequired ? " (required)" : ""}
            </Link>
          ))}
        </div>
      </section>
    </>
  );
}
