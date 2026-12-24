"use client";
import { translate as pulseT, translateServerMessage } from "../i18n";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Globe, Languages, Menu, Settings2 } from "lucide-react";
import { Button, CustomSelect, DateRangePicker, Dialog, Logo, presetRange } from "@pulse/ui";
import { BoardLayout, ShareLink } from "@/lib/api";
import dynamic from "next/dynamic";
import { OverviewView } from "@/components/website/OverviewView";
import { localeNames, locales, useLanguage, useT, type Locale } from "@/i18n";
import { applyAppearance } from "./AccountScreens";

// Share and embed links are opened cold by people outside the app, and
// only one section renders at a time. Overview is the landing section
// so it ships up front; every other section loads on first visit
// instead of riding in the initial bundle.
const BoardGrid = dynamic(() =>
  import("@/components/Boards").then((m) => m.BoardGrid));
const TrackedDetail = dynamic(() =>
  import("@/components/Tracked").then((m) => m.TrackedDetail));
const SessionProfile = dynamic(() => import("@/components/SessionProfile"));
const EventsView = dynamic(() =>
  import("@/components/website/EventsView").then((m) => m.EventsView));
const SessionsView = dynamic(() =>
  import("@/components/website/SessionsView").then((m) => m.SessionsView));
const RealtimeView = dynamic(() =>
  import("@/components/website/RealtimeView").then((m) => m.RealtimeView));
const CompareView = dynamic(() =>
  import("@/components/website/CompareView").then((m) => m.CompareView));
const BreakdownView = dynamic(() =>
  import("@/components/website/BreakdownView").then((m) => m.BreakdownView));
const GoalsView = dynamic(() =>
  import("@/components/website/GoalsView").then((m) => m.GoalsView));
const FunnelsView = dynamic(() =>
  import("@/components/website/FunnelsView").then((m) => m.FunnelsView));
const JourneysView = dynamic(() =>
  import("@/components/website/JourneysView").then((m) => m.JourneysView));
const RetentionView = dynamic(() =>
  import("@/components/website/RetentionView").then((m) => m.RetentionView));
const UtmView = dynamic(() =>
  import("@/components/website/UtmView").then((m) => m.UtmView));
const RevenueView = dynamic(() =>
  import("@/components/website/RevenueView").then((m) => m.RevenueView));
const AttributionView = dynamic(() =>
  import("@/components/website/AttributionView").then((m) => m.AttributionView));
const PerformanceView = dynamic(() =>
  import("@/components/website/PerformanceView").then((m) => m.PerformanceView));

type Entity = {
  type: "website" | "link" | "pixel" | "board";
  id: string; name: string; domain?: string | null; url?: string; slug?: string;
  description?: string | null; boardType?: string; parameters?: BoardLayout;
};

const SECTIONS: { group: string; items: { path: string; label: string }[] }[] = [
  { group: "Traffic", items: [
    { path: "", label: "Overview" },
    { path: "events", label: "Events" },
    { path: "sessions", label: "Sessions" },
    { path: "realtime", label: "Realtime" },
    { path: "compare", label: "Compare" },
    { path: "breakdown", label: "Breakdown" },
  ] },
  { group: "Behavior", items: [
    { path: "goals", label: "Goals" },
    { path: "funnels", label: "Funnels" },
    { path: "journeys", label: "Journeys" },
    { path: "retention", label: "Retention" },
  ] },
  { group: "Growth", items: [
    { path: "utm", label: "UTM" },
    { path: "revenue", label: "Revenue" },
    { path: "attribution", label: "Attribution" },
  ] },
  { group: "Monitoring", items: [
    { path: "performance", label: "Performance" },
  ] },
];

const ALLOWED = new Set(SECTIONS.flatMap((s) => s.items.map((i) => i.path)));

export default function SharePage({ slug, path, embed = false }: {
  slug: string; path: string[]; embed?: boolean;
}) {
  const router = useRouter();
  const t = useT();
  const { locale, setLocale } = useLanguage();
  const [share, setShare] = useState<ShareLink | null>(null);
  const [entity, setEntity] = useState<Entity | null>(null);
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [needsPassword, setNeedsPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [checking, setChecking] = useState(false);
  const [navOpen, setNavOpen] = useState(true);
  const [theme, setTheme] = useState("system");
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [timezone, setTimezone] = useState("local");
  const [range, setRange] = useState(() => presetRange("30d"));
  const [defaultRange, setDefaultRange] = useState("30d");
  useEffect(() => {
    setNavOpen(window.innerWidth > 820);
    applyAppearance();
    const params = new URLSearchParams(window.location.search);
    const label = params.get("rangeLabel") || "";
    const known: Record<string, string> = {
      "Today": "today", "Last 7 days": "7d",
      "Last 30 days": "30d", "Last 90 days": "90d",
    };
    if (known[label]) setDefaultRange(known[label]);
    else if (params.get("startAt") && params.get("endAt")) {
      const days = Math.round((Number(params.get("endAt"))
        - Number(params.get("startAt"))) / 86400000);
      setDefaultRange(days <= 1 ? "today" : days <= 7 ? "7d" : days <= 30 ? "30d" : "90d");
    }
  }, []);
  const section = path[0] || "";

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const result = await fetch("/api/share", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ slug, embed }),
        }).then(async (res) => {
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            const failure = new Error(translateServerMessage(data?.error?.message || "Share link not found")) as
              Error & { code?: string };
            failure.code = data?.error?.code;
            throw failure;
          }
          return data as { token: string; share: ShareLink; entity: Entity };
        });
        if (cancelled) return;
        window.sessionStorage.setItem("pulse_share_token", result.token);
        window.sessionStorage.setItem("pulse_share_slug", slug);
        setToken(result.token);
        setShare(result.share);
        setEntity(result.entity);
        const pinned = result.share.parameters?.theme;
        const savedTheme = window.localStorage.getItem("pulse_theme") || "system";
        setTheme(pinned && pinned !== "system" ? pinned : savedTheme);
        setTimezone(window.localStorage.getItem("pulse_timezone") || "local");
      } catch (err) {
        window.sessionStorage.removeItem("pulse_share_token");
        window.sessionStorage.removeItem("pulse_share_slug");
        if (cancelled) return;
        if ((err as { code?: string })?.code === "share-password-required" && !embed) {
          setNeedsPassword(true);
        } else {
          setError(err instanceof Error ? err.message : pulseT("Share link not found"));
        }
      }
    })();
    return () => { cancelled = true; };
  }, [slug, embed]);

  useEffect(() => {
    /* Accent comes from the saved appearance; theme may be pinned by
       the share owner, which wins over the saved theme here. */
    applyAppearance();
    if (theme === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
  }, [theme]);

  // Disallowed sub-paths bounce back to the share root.
  useEffect(() => {
    if (!entity) return;
    if (entity.type !== "website" && path.length) router.replace(`/share/${slug}`);
    else if (entity.type === "website" && section && !ALLOWED.has(section)) {
      router.replace(`/share/${slug}`);
    }
  }, [entity, path.length, section, slug, router]);



  const submitPassword = async () => {
    setPasswordError(""); setChecking(true);
    try {
      const res = await fetch(`/api/share/${encodeURIComponent(slug)}/authenticate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(translateServerMessage(data?.error?.message || "That password is not right"));
      window.sessionStorage.setItem("pulse_share_token", data.token);
      window.sessionStorage.setItem("pulse_share_slug", slug);
      setToken(data.token);
      setShare(data.share);
      setEntity(data.entity);
      setNeedsPassword(false);
      setPassword("");
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : pulseT("That password is not right"));
    } finally {
      setChecking(false);
    }
  };

  if (needsPassword) {
    return (
      <div className="login-wrap">
        <div className="login-card">
          <Logo size={40} />
          <h1 style={{ fontSize: 22 }}>{t("This share link needs a password")}</h1>
          <p className="muted"> {pulseT("Enter the password from whoever sent you this link.")} </p>
          {passwordError && <p className="error-text" role="alert">{passwordError}</p>}
          <div className="field" style={{ marginBottom: 14 }}>
            <label htmlFor="share-password">{t("Password")}</label>
            <input id="share-password" className="input" type="password" value={password}
              autoComplete="current-password"
              onChange={(event) => setPassword(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter") submitPassword(); }} />
          </div>
          <Button variant="primary" disabled={checking || !password} onClick={submitPassword}>
            {t("Open shared view")}
          </Button>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="login-wrap">
        <div className="login-card" style={{ textAlign: "center" }}>
          <Logo size={40} />
          <h1 style={{ fontSize: 22 }}> {pulseT("This share link is not available")} </h1>
          <p className="muted">
            {error.toLowerCase().includes("expired")
              ? pulseT("This link has expired. Ask whoever sent it for a new one.")
              : pulseT("It may have been deleted, or the address may be wrong.")}
          </p>
          <Link prefetch={false} className="btn primary" href="/login">{t("Sign in to Pulse")}</Link>
        </div>
      </div>
    );
  }

  if (!share || !entity || !token) {
    return <div className="card empty" style={{ margin: 24 }}>{t("Loading shared view")}</div>;
  }

  const allowFiltering = Boolean(share.parameters?.allowFiltering);
  const pinnedTheme = share.parameters?.theme && share.parameters.theme !== "system"
    ? share.parameters.theme : null;

  const renderWebsiteSection = () => {
    if (section === "sessions" && path[1]) {
      return (
        <>
          <div className="page-header">
            <div>
              <h1>{t("Visitor profile")}</h1>
              <p> {pulseT("Everything recorded for this visitor on this website.")} </p>
            </div>
            <Link prefetch={false} className="btn outline" href={`/share/${slug}/sessions`}>
              {t("All sessions")}
            </Link>
          </div>
          <SessionProfile websiteId={entity.id} sessionId={path[1]} />
        </>
      );
    }
    switch (section) {
      case "events": return <EventsView websiteId={entity.id} />;
      case "sessions": return <SessionsView websiteId={entity.id} />;
      case "realtime": return <RealtimeView websiteId={entity.id} />;
      case "compare": return <CompareView websiteId={entity.id} />;
      case "breakdown": return <BreakdownView websiteId={entity.id} />;
      case "goals": return <GoalsView websiteId={entity.id} />;
      case "funnels": return <FunnelsView websiteId={entity.id} />;
      case "journeys": return <JourneysView websiteId={entity.id} />;
      case "retention": return <RetentionView websiteId={entity.id} />;
      case "utm": return <UtmView websiteId={entity.id} />;
      case "revenue": return <RevenueView websiteId={entity.id} />;
      case "attribution": return <AttributionView websiteId={entity.id} />;
      case "performance": return <PerformanceView websiteId={entity.id} />;
      default: return <OverviewView websiteId={entity.id} />;
    }
  };

  return (
    <div className="share-shell">
      <header className="share-topbar">
        <button type="button" className="btn quiet sm hamburger"
          aria-label={t(navOpen ? "Close navigation" : "Open navigation")}
          aria-expanded={navOpen}
          onClick={() => setNavOpen(!navOpen)} style={{ display: "inline-flex" }}>
          <Menu size={18} />
        </button>
        <span style={{ display: "flex", alignItems: "center", gap: 10, fontWeight: 700 }}>
          <Logo size={28} /> pulse
        </span>
        <span className="muted small">
          {t("Shared view")} · {entity.name}
          {entity.domain ? ` · ${entity.domain}` : ""}
        </span>
        <span style={{ flex: 1 }} />
        {!pinnedTheme && (
          <CustomSelect label={t("Theme")} value={theme}
            onChange={(value) => { setTheme(value); window.localStorage.setItem("pulse_theme", value); }}
            options={[
              { value: "system", label: t("Theme: system") },
              { value: "light", label: t("Theme: light") },
              { value: "dark", label: t("Theme: dark") },
            ]} />
        )}
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Languages size={16} />
          <CustomSelect label={t("Language")} value={locale}
            onChange={(value) => setLocale(value as Locale)}
            options={locales.map((code) => ({ value: code, label: localeNames[code] }))} />
        </span>
        <Button variant="outline" size="sm" onClick={() => setPrefsOpen(true)}>
          <Settings2 size={14} /> {t("Preferences")}
        </Button>
      </header>

      <div className={`share-body ${navOpen ? "" : "nav-hidden"}`}>
        <aside className={`share-nav ${navOpen ? "" : "nav-hidden"}`} aria-label={t("Shared view")}>
          {entity.type === "website" ? SECTIONS.map((group) => (
            <div key={group.group}>
              <div className="nav-heading">{t(group.group)}</div>
              {group.items.map((item) => (
                <Link prefetch={false} key={item.path || "overview"}
                  href={embed
                    ? (item.path ? `/embed/${slug}?section=${item.path}` : `/embed/${slug}`)
                    : item.path ? `/share/${slug}/${item.path}` : `/share/${slug}`}
                  onClick={() => { if (window.innerWidth <= 820) setNavOpen(false); }}
                  className={`nav-row ${section === item.path ? "active" : ""}`}>
                  <Globe size={16} /> {t(item.label)}
                </Link>
              ))}
            </div>
          )) : (
            <>
              <div className="nav-heading"> {pulseT("Shared")} </div>
              <span className="nav-row active"><Globe size={16} /> {entity.name}</span>
              <p className="muted small" style={{ padding: "0 12px" }}>
                 {pulseT("This is a read-only shared view.")}
</p>
            </>
          )}
        </aside>

        <main className={`content share-content ${allowFiltering ? "" : "share-fixed"}`}
          style={{ paddingTop: 0 }}>
          {entity.type === "website" && renderWebsiteSection()}
          {(entity.type === "link" || entity.type === "pixel") && (
            <TrackedDetail kind={entity.type} id={entity.id} shareToken={token}
              entity={{ name: entity.name, url: entity.url, slug: entity.slug }} />
          )}
          {entity.type === "board" && (
            <>
              <div className="page-header">
                <div>
                  <h1>{entity.name}</h1>
                  <p>{entity.description || pulseT("Shared board")}</p>
                </div>
                {allowFiltering && <DateRangePicker value={range} onChange={setRange} />}
              </div>
              <BoardGrid layout={entity.parameters || { rows: [] }} range={range} shareToken={token} />
            </>
          )}
          <footer className="muted small" style={{ padding: "24px 0", borderTop: "1px solid var(--border)", marginTop: 24 }}>
             {pulseT("Shared with Pulse, privacy-first analytics. No cookies are set for visitors.")}
</footer>
        </main>
      </div>

      {prefsOpen && (
        <Dialog title={t("Preferences")} onClose={() => setPrefsOpen(false)}>
          <div className="field" style={{ marginBottom: 12 }}>
            <span className="field-label">{t("Timezone")}</span>
            <CustomSelect label={t("Timezone")} value={timezone}
              onChange={(value) => {
                setTimezone(value);
                if (value === "local") window.localStorage.removeItem("pulse_timezone");
                else window.localStorage.setItem("pulse_timezone", value);
              }}
              options={[
                { value: "local", label: t("Your timezone") },
                { value: "UTC", label: pulseT("UTC") },
                { value: "Asia/Kolkata", label: pulseT("Asia/Kolkata") },
                { value: "Europe/London", label: pulseT("Europe/London") },
                { value: "America/New_York", label: pulseT("America/New_York") },
              ]} />
          </div>
          <div className="field" style={{ marginBottom: 16 }}>
            <span className="field-label">{t("Default date range")}</span>
            <CustomSelect label={t("Default date range")} value={defaultRange}
              onChange={(value) => {
                const next = presetRange(value);
                const params = new URLSearchParams(window.location.search);
                params.set("startAt", String(next.start.getTime()));
                params.set("endAt", String(next.end.getTime()));
                params.set("rangeLabel", next.label);
                window.location.search = params.toString();
              }}
              options={[
                { value: "today", label: t("Today") },
                { value: "7d", label: t("Last 7 days") },
                { value: "30d", label: t("Last 30 days") },
                { value: "90d", label: t("Last 90 days") },
              ]} />
          </div>
          <p className="muted small">
            {t("The interface, server messages and Pulse-generated labels use this language. Your own content, event names and email templates stay as written.")}
          </p>
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <Button variant="primary" onClick={() => setPrefsOpen(false)}>{t("Done")}</Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
