"use client";
import { Logo } from "@pulse/ui";
import { useT } from "@/i18n";

/* Shown while the sign-in screen loads, in the same card and position
   as the form, so the page never sits blank. */
export default function LoginLoading() {
  const t = useT();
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
        <div className="skeleton-rows" aria-hidden="true">
          <div className="skeleton" style={{ height: 40 }} />
          <div className="skeleton" style={{ height: 40 }} />
          <div className="skeleton" style={{ height: 40 }} />
        </div>
      </div>
    </main>
  );
}
