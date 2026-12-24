"use client";
import { translate as pulseT } from "../i18n";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, KeyRound, BadgeCheck, BarChart3, Bell, Bug, CircleDot, Crosshair, Database, FileUp, Flame, FlaskConical, Gauge, GitCompareArrows, Globe, HeartPulse, Layers, LayoutDashboard, LayoutGrid, Lightbulb, Link2, ListChecks, LogOut, Mail, Megaphone, Menu, MessageCircleQuestion, MousePointerClick, Play, Radio, Repeat, Route, Search, ShieldCheck, Settings, SlidersHorizontal, Table2, Target, User, Users, UsersRound, Wallet, Waypoints } from "lucide-react";
import { Button, CustomSelect, Logo } from "@pulse/ui";
import { api, ApiError, Me, Team, Website } from "@/lib/api";
import { applyAppearance, TwoFactorSetupFlow } from "./AccountScreens";
import { syncAccountLanguage, useT } from "@/i18n";
import KeyboardShortcuts from "./KeyboardShortcuts";
import { CommandPalette, TabLiveCount } from "./website/GapViews";

function ShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const t = useT();
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [navOpen, setNavOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pwError, setPwError] = useState("");
  const [teams, setTeams] = useState<Team[]>([]);
  const [setupBanner, setSetupBanner] = useState(false);
  const [websites, setWebsites] = useState<Website[]>([]);
  const [shellError, setShellError] = useState("");
  const [apiDown, setApiDown] = useState(false);
  const websiteMatch = pathname.match(/^\/websites\/([0-9a-f-]{36})/);
  const websiteId = websiteMatch && !pathname.endsWith("/settings") ? websiteMatch[1] : null;
  const settingsContext = pathname.startsWith("/settings")
    || (websiteMatch && pathname.endsWith("/settings"));
  const adminContext = pathname.startsWith("/admin");

  useEffect(() => {
    document.querySelector(".sidebar .nav-row.active")
      ?.scrollIntoView({ block: "nearest" });
  }, [pathname]);

  useEffect(() => { applyAppearance(); }, []);

  useEffect(() => {
    api<Me>("/api/me").then((me) => { setMe(me); syncAccountLanguage(me); }).catch((err) => {
      /* Only an auth answer means signed out. A server that does not
         answer gets a clear error screen, not a trip to sign-in. */
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        router.push("/login");
      } else {
        setApiDown(true);
      }
    });
  }, [router]);

  /* Shell data loads only for an unrestricted account. While a first
     password or two-factor setup is still open, those requests would
     answer with errors behind the gate screen. */
  const gated = !me || me.passwordChangeRequired || me.twoFactorSetupRequired;
  useEffect(() => {
    if (gated) return;
    const loadFailed = (what: string) => (err: unknown) => setShellError(
      `${what} could not be loaded: ${err instanceof Error ? err.message : "the server did not answer"}. Reload the page to try again.`);
    api<Team[]>("/api/teams").then(setTeams).catch(loadFailed("Your teams"));
    api<Website[]>("/api/websites").then(setWebsites).catch(loadFailed("Your websites"));
    api<{ dismissed: boolean; complete: boolean }>("/api/pulse/onboarding")
      .then((state) => setSetupBanner(!state.dismissed && !state.complete))
      .catch(loadFailed("Setup status"));
  }, [gated]);

  const logout = async () => {
    try {
      await api("/api/auth/logout", { method: "POST" });
      router.push("/login");
    } catch (err) {
      setShellError(`Log out did not finish: ${
        err instanceof Error ? err.message : "the server did not answer"
      }. You may still be signed in on this device. Try again before leaving it.`);
    }
  };

  const changePassword = async () => {
    setPwError("");
    try {
      const result = await api<{ user: Me }>("/api/me/password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setMe(result.user);
      /* Screens behind the dialog loaded while the account was still
         restricted and show stale errors and empty lists. Reload so
         they fetch again with the restriction lifted. */
      window.location.reload();
    } catch (error) {
      setPwError(error instanceof Error ? error.message : "Could not change password");
    }
  };

  const currentWebsite = websiteId ? websites.find((site) => site.id === websiteId) : null;
  // The top bar only carries context the sidebar does not already show.
  // Inside a website that is a breadcrumb naming the site and section;
  // on a team page it is the team name. Everywhere else the active
  // sidebar item already says where you are, so nothing is repeated.
  const WEBSITE_SECTIONS: Record<string, string> = {
    "": "Overview", events: "Events", sessions: "Sessions", realtime: "Realtime",
    compare: "Compare", breakdown: "Breakdown", goals: "Goals", funnels: "Funnels",
    journeys: "Journeys", retention: "Retention", heatmaps: "Heatmaps",
    replays: "Replays", utm: "UTM", revenue: "Revenue", attribution: "Attribution",
    performance: "Performance", errors: "Errors", privacy: "Privacy and retention",
    import: "CSV importer", exports: "Warehouse export", segments: "Segments",
    cohorts: "Cohorts", insights: "Insights", ask: "Ask Pulse", alerts: "Alerts",
    reports: "Scheduled reports", debugger: "Live debugger",
    experiments: "Experiments", "revenue-tracking": "Revenue tracking",
    uptime: "Uptime", vitals: "Web vitals", quality: "Data quality",
    "broken-pages": "Broken pages", "campaign-links": "Campaign links",
    "badge-webhooks": "Badge, status and webhooks", searches: "Search keywords", ads: "Ads",
    engagement: "Engagement", "monthly-cohorts": "Monthly cohorts", gaps: "More tools",
  };
  const websiteSection = websiteId
    ? WEBSITE_SECTIONS[pathname.split("/")[3] || ""] || ""
    : "";
  const breadcrumb = websiteId
    ? [t("Websites"), currentWebsite?.name || "",
      websiteSection ? t(websiteSection) : ""].filter(Boolean).join(" / ")
    : pathname.startsWith("/teams/") && pathname.split("/")[2]
      ? [t("Teams"), teams.find((team) => team.id === pathname.split("/")[2])?.name || ""].filter(Boolean).join(" / ")
      : null;

  const navLink = (href: string, label: string, Icon: typeof Globe) => (
    <Link prefetch={false} key={href} href={href} onClick={() => setNavOpen(false)}
      className={`nav-row ${pathname === href
        || (["/boards", "/links", "/pixels", "/teams", "/settings/teams", "/settings/websites", "/admin/users", "/admin/websites", "/admin/teams"].includes(href) && pathname.startsWith(`${href}/`))
        || (href.endsWith("/sessions") && pathname.startsWith(`${href}/`))
        || (href.endsWith("/replays") && pathname.startsWith(`${href}/`))
        || (href.endsWith("/errors") && pathname.startsWith(`${href}/`)) ? "active" : ""}`}>
      <Icon size={16} /> {t(label)}
    </Link>
  );

  if (apiDown) {
    return (
      <main className="login-wrap">
        <div className="login-card" role="alert">
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 24 }}>
            <Logo size={36} />
            <span style={{ fontSize: 20, fontWeight: 700, letterSpacing: "-.01em" }}>pulse</span>
          </div>
          <h1 style={{ fontSize: 24, margin: "0 0 4px" }}>{t("Pulse could not reach the server")}</h1>
          <p className="muted" style={{ marginTop: 0, marginBottom: 24 }}>
            {t("The server did not answer. Your sign-in may still be valid. Check the connection and try again.")}
          </p>
          <Button variant="primary" onClick={() => window.location.reload()}
            style={{ width: "100%", justifyContent: "center", height: 44 }}>
            {t("Try again")}
          </Button>
        </div>
      </main>
    );
  }

  /* First sign-in gates get a clean screen of their own. The app behind
     them has nothing loaded yet, so a dialog over empty lists and error
     banners only reads as broken. */
  if (!me) {
    return (
      <main className="login-wrap">
        <div className="login-card" role="status" aria-label={t("Loading")}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 24 }}>
            <Logo size={36} />
            <span style={{ fontSize: 20, fontWeight: 700, letterSpacing: "-.01em" }}>pulse</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "28px 0" }}>
            <span className="spinner" aria-hidden="true" />
            <span className="muted">{t("Loading")}</span>
          </div>
        </div>
      </main>
    );
  }

  if (me.passwordChangeRequired) {
    return (
      <main className="login-wrap">
        <div className="login-card">
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 24 }}>
            <Logo size={36} />
            <span style={{ fontSize: 20, fontWeight: 700, letterSpacing: "-.01em" }}>pulse</span>
          </div>
          <h1 style={{ fontSize: 24, margin: "0 0 4px" }}>{t("Set a new password")}</h1>
          <p className="muted" style={{ marginTop: 0, marginBottom: 24 }}>
            {pulseT("This account still uses its first password. Choose a new one to continue.")}
          </p>
          <form onSubmit={(e) => { e.preventDefault(); changePassword(); }}>
            <div className="field" style={{ marginBottom: 12 }}>
              <label htmlFor="current-password">{t("Current password")}</label>
              <input id="current-password" className="input" type="password" value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)} autoComplete="current-password" />
            </div>
            <div className="field" style={{ marginBottom: 12 }}>
              <label htmlFor="new-password">{t("New password")}</label>
              <input id="new-password" className="input" type="password" value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" />
              <p className="muted small"> {pulseT("At least 8 characters.")} </p>
            </div>
            {pwError && <p className="error-text" role="alert">{pwError}</p>}
            <Button variant="primary" type="submit"
              disabled={!currentPassword || newPassword.length < 8}
              title={newPassword.length < 8 ? "Use at least 8 characters" : undefined}
              style={{ width: "100%", justifyContent: "center", height: 44 }}>
              {t("Save new password")}
            </Button>
          </form>
          <Button variant="quiet" size="sm" onClick={logout} style={{ marginTop: 16 }}>
            <LogOut size={16} /> {t("Log out")}
          </Button>
        </div>
      </main>
    );
  }

  if (me.twoFactorSetupRequired) {
    return (
      <main className="login-wrap">
        <div className="login-card" style={{ maxWidth: 560 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 24 }}>
            <Logo size={36} />
            <span style={{ fontSize: 20, fontWeight: 700, letterSpacing: "-.01em" }}>pulse</span>
          </div>
          <h1 style={{ fontSize: 24, margin: "0 0 4px" }}>{t("Set up two-factor sign-in")}</h1>
          <p className="muted" style={{ marginTop: 0, marginBottom: 24 }}>
            {pulseT("Two-factor sign-in is required for your account. Set it up to continue.")}
          </p>
          <TwoFactorSetupFlow onDone={() => {
            setMe({ ...me, twoFactorSetupRequired: false, twoFactorEnabled: true });
            window.location.reload();
          }} />
          <Button variant="quiet" size="sm" onClick={logout} style={{ marginTop: 16 }}>
            <LogOut size={16} /> {t("Log out")}
          </Button>
        </div>
      </main>
    );
  }

  return (
    <div className="shell">
      <KeyboardShortcuts />
      <CommandPalette websiteId={websiteId} />
      {websiteId && <TabLiveCount websiteId={websiteId} />}
      <header className="topbar">
        <button type="button" className="btn quiet sm hamburger" aria-label={t(navOpen ? "Close navigation" : "Open navigation")} aria-expanded={navOpen} onClick={() => setNavOpen(!navOpen)}>
          <Menu size={18} />
        </button>
        <span className="mobile-brand"><Logo size={24} /> pulse</span>
        {breadcrumb && (
          <span className="topbar-context" style={{ marginLeft: 4, fontWeight: 600 }}>
            {breadcrumb}
          </span>
        )}
        <span className="spacer" />
        {me?.username === "demo" && <span className="small muted topbar-user">{me.displayName || me.username}</span>}
        <Button variant="quiet" size="sm" onClick={logout} aria-label={t("Log out")}><LogOut size={16} /> <span className="logout-label">{t("Log out")}</span></Button>
      </header>
      {navOpen && <button type="button" className="nav-backdrop" aria-label={t("Close navigation")} onClick={() => setNavOpen(false)} />}
      <div className="body-grid">
        <aside className={`sidebar ${navOpen ? "open" : ""}`}>
          <div className="brand-row"><Logo /> pulse</div>
          <nav className="sidebar-nav" aria-label={pulseT("Main")}>
            {settingsContext ? (
              <>
                {navLink("/websites", "Back", ArrowLeft)}
                <div className="nav-heading">{t("Settings")}</div>
                {navLink("/settings/preferences", "Preferences", SlidersHorizontal)}
                {navLink("/settings/profile", "Profile", User)}
                {navLink("/settings/teams", "Teams", UsersRound)}
                {navLink("/settings/websites", "Websites", Globe)}
                {navLink("/settings/security", "Security", ShieldCheck)}
                {navLink("/settings/api-keys", "API keys", KeyRound)}
              </>
            ) : adminContext ? (
              <>
                {navLink("/websites", "Back", ArrowLeft)}
                <div className="nav-heading">{t("Admin")}</div>
                {navLink("/admin/users", "Users", Users)}
                {navLink("/admin/websites", "Websites", Globe)}
                {navLink("/admin/teams", "Teams", UsersRound)}
                {navLink("/admin/security", "Security", ShieldCheck)}
                {navLink("/admin/audit", "Audit log", ListChecks)}
                {navLink("/admin/scheduler", "Scheduler", SlidersHorizontal)}
                {navLink("/admin/settings", "Settings", Settings)}
              </>
            ) : websiteId ? (
              <>
                {navLink("/websites", "Back", ArrowLeft)}
                <div className="nav-heading">{t("Pulse")}</div>
                {navLink(`/websites/${websiteId}/insights`, "Insights", Lightbulb)}
                {navLink(`/websites/${websiteId}/ask`, "Ask Pulse", MessageCircleQuestion)}
                {navLink(`/websites/${websiteId}/alerts`, "Alerts", Bell)}
                {navLink(`/websites/${websiteId}/reports`, "Scheduled reports", Mail)}
                <div className="nav-heading">{t("Traffic")}</div>
                {navLink(`/websites/${websiteId}`, "Overview", BarChart3)}
                {navLink(`/websites/${websiteId}/events`, "Events", MousePointerClick)}
                {navLink(`/websites/${websiteId}/sessions`, "Sessions", Users)}
                {navLink(`/websites/${websiteId}/realtime`, "Realtime", Radio)}
                {navLink(`/websites/${websiteId}/debugger`, "Live debugger", Radio)}
                {navLink(`/websites/${websiteId}/compare`, "Compare", GitCompareArrows)}
                {navLink(`/websites/${websiteId}/breakdown`, "Breakdown", Table2)}
                {navLink(`/websites/${websiteId}/searches`, "Search keywords", Search)}
                <div className="nav-heading">{t("Behavior")}</div>
                {navLink(`/websites/${websiteId}/goals`, "Goals", Target)}
                {navLink(`/websites/${websiteId}/funnels`, "Funnels", Waypoints)}
                {navLink(`/websites/${websiteId}/journeys`, "Journeys", Route)}
                {navLink(`/websites/${websiteId}/retention`, "Retention", Repeat)}
                {navLink(`/websites/${websiteId}/heatmaps`, "Heatmaps", Flame)}
                {navLink(`/websites/${websiteId}/engagement`, "Engagement", MousePointerClick)}
                {navLink(`/websites/${websiteId}/replays`, "Replays", Play)}
                <div className="nav-heading">{t("Audience")}</div>
                {navLink(`/websites/${websiteId}/segments`, "Segments", Layers)}
                {navLink(`/websites/${websiteId}/cohorts`, "Cohorts", CircleDot)}
                {navLink(`/websites/${websiteId}/monthly-cohorts`, "Monthly cohorts", Repeat)}
                <div className="nav-heading">{t("Growth")}</div>
                {navLink(`/websites/${websiteId}/ads`, "Ads", Megaphone)}
                {navLink(`/websites/${websiteId}/utm`, "UTM", Megaphone)}
                {navLink(`/websites/${websiteId}/campaign-links`, "Campaign links", Link2)}
                {navLink(`/websites/${websiteId}/experiments`, "Experiments", FlaskConical)}
                {navLink(`/websites/${websiteId}/revenue-tracking`, "Revenue tracking", Wallet)}
                {navLink(`/websites/${websiteId}/revenue`, "Revenue", Wallet)}
                {navLink(`/websites/${websiteId}/attribution`, "Attribution", GitCompareArrows)}
                <div className="nav-heading">{t("Monitoring")}</div>
                {navLink(`/websites/${websiteId}/uptime`, "Uptime", HeartPulse)}
                {navLink(`/websites/${websiteId}/vitals`, "Web vitals", Gauge)}
                {navLink(`/websites/${websiteId}/performance`, "Performance", Gauge)}
                {navLink(`/websites/${websiteId}/errors`, "Errors", Bug)}
                {navLink(`/websites/${websiteId}/quality`, "Data quality", ShieldCheck)}
                {navLink(`/websites/${websiteId}/broken-pages`, "Broken pages", Bug)}
                <div className="nav-heading">{t("Settings")}</div>
                {navLink(`/websites/${websiteId}/privacy`, "Privacy and retention", ShieldCheck)}
                {navLink(`/websites/${websiteId}/import`, "CSV importer", FileUp)}
                {navLink(`/websites/${websiteId}/badge-webhooks`, "Badge, status and webhooks", BadgeCheck)}
                {navLink(`/websites/${websiteId}/exports`, "Warehouse export", Database)}
                {navLink(`/websites/${websiteId}/gaps`, "More tools", LayoutGrid)}
                {navLink(`/websites/${websiteId}/settings`, "Site settings", Settings)}
              </>
            ) : (
              <>
                <div style={{ padding: "0 4px 10px" }}>
                  <CustomSelect label={t("Team context")}
                    value={pathname.startsWith("/teams/") ? pathname.split("/")[2] : "personal"}
                    onChange={(value) => router.push(value === "personal" ? "/websites" : `/teams/${value}`)}
                    options={[
                      { value: "personal", label: t("Personal") },
                      ...teams.map((team) => ({ value: team.id, label: team.name })),
                    ]} />
                </div>
                {navLink("/dashboard", "Dashboard", LayoutDashboard)}
                {navLink("/boards", "Boards", Table2)}
                {navLink("/websites", "Websites", Globe)}
                {navLink("/links", "Links", Link2)}
                {navLink("/pixels", "Pixels", Crosshair)}
                <div className="nav-heading">{t("Pulse")}</div>
                {navLink("/rollup", "Roll-up", BarChart3)}
                {navLink("/compare-websites", "Compare websites", GitCompareArrows)}
                {navLink("/dashboards", "Custom dashboards", LayoutGrid)}
                {navLink("/getting-started", "Getting started", ListChecks)}
                <div className="nav-heading">{t("Workspace")}</div>
                {navLink("/teams", "Teams", UsersRound)}
                {navLink("/settings/preferences", "Settings", Settings)}
                {me?.role === "admin" && navLink("/admin/users", "Admin", ShieldCheck)}
                {me?.role === "admin" && navLink("/operations", "Operations", SlidersHorizontal)}
              </>
            )}
          </nav>
        </aside>
        <main className="content">
          {shellError && (
            <div className="card" role="alert" style={{ marginTop: 16, display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
              <span style={{ flex: 1, minWidth: 220 }}>{shellError}</span>
              <Button variant="outline" size="sm" onClick={() => window.location.reload()}>{t("Retry")}</Button>
              <Button variant="quiet" size="sm" onClick={() => setShellError("")}>{t("Dismiss")}</Button>
            </div>
          )}
          {setupBanner && pathname !== "/getting-started" && (
            <div className="card" role="status" style={{
              marginTop: 16, display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center",
            }}>
              <span style={{ flex: 1, minWidth: 220 }}>
                <strong>{t("Getting started")}.</strong>{" "}
                <span className="muted"> {pulseT("A few setup steps are still open.")} </span>
              </span>
              <Link href="/getting-started" className="btn outline sm">{t("Open checklist")}</Link>
              <Button variant="quiet" size="sm" onClick={async () => {
                try {
                  await api("/api/pulse/onboarding", {
                    method: "PUT", body: JSON.stringify({ dismissed: true }),
                  });
                  setSetupBanner(false);
                } catch (err) {
                  setShellError(`The setup reminder could not be dismissed: ${
                    err instanceof Error ? err.message : "the server did not answer"}.`);
                }
              }}>{t("Dismiss")}</Button>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}

export default function Shell({ children }: { children: React.ReactNode }) {
  /* LanguageProvider lives in the root layout so sign-in, share and
     status screens share the same language state as the shell. */
  return <ShellInner>{children}</ShellInner>;
}
