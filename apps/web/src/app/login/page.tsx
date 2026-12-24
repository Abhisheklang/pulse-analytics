"use client";
import { translate as pulseT } from "../../i18n";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Logo } from "@pulse/ui";
import { api } from "@/lib/api";
import { useT } from "@/i18n";
export default function LoginPage() {
  const t = useT();
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [providerError, setProviderError] = useState("");
  const [busy, setBusy] = useState(false);
  const [providers, setProviders] = useState<{
    google: boolean; oidc: { label: string } | null; saml: { label: string } | null;
  }>({ google: false, oidc: null, saml: null });
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const fromRedirect = params.get("error");
    if (fromRedirect) setError(fromRedirect);
    api<{ google: boolean; oidc: { label: string } | null; saml: { label: string } | null }>("/api/auth/providers")
      .then(setProviders)
      .catch((err) => setProviderError(
        `Single sign-on options could not be loaded: ${
          err instanceof Error ? err.message : "the server did not answer"
        }. If you normally sign in with Google, OIDC or SAML, reload this page or contact your admin.`));
  }, []);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(""); setBusy(true);
    try {
      const result = await api<{ requiresTwoFactor?: boolean; partialToken?: string }>(
        "/api/auth/login", { method: "POST", body: JSON.stringify({ username, password }) });
      if (result.requiresTwoFactor && result.partialToken) {
        window.sessionStorage.setItem("pulse_partial_token", result.partialToken);
        router.push("/login/two-factor");
        return;
      }
      router.push("/websites");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Could not sign in"));
      setBusy(false);
    }
  };
  return (
    <main className="login-wrap">
      <form className="login-card" onSubmit={submit}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 24 }}>
          <Logo size={36} />
          <span style={{ fontSize: 20, fontWeight: 700, letterSpacing: "-.01em" }}>pulse</span>
        </div>
        <h1 style={{ fontSize: 24, margin: "0 0 4px" }}>{t("Welcome back")}</h1>
        <p className="muted" style={{ marginTop: 0, marginBottom: 24 }}>{t("Sign in to see how your sites are doing.")}</p>
        <div className="field" style={{ marginBottom: 14 }}>
          <label htmlFor="username">{t("Username")}</label>
          <input id="username" className="input" value={username} autoComplete="username"
            onChange={(e) => setUsername(e.target.value)} required />
        </div>
        <div className="field" style={{ marginBottom: 18 }}>
          <label htmlFor="password">{t("Password")}</label>
          <input id="password" className="input" type="password" value={password} autoComplete="current-password"
            onChange={(e) => setPassword(e.target.value)} required />
        </div>
        {error && <p className="error-text" role="alert">{error}</p>}
        <Button variant="primary" type="submit" disabled={busy} style={{ width: "100%", justifyContent: "center", height: 40 }}>
          {busy ? t("Signing in") : t("Sign in")}
        </Button>
        {providerError && <p className="error-text" role="alert">{providerError}</p>}
        {(providers.google || providers.oidc || providers.saml) && (
          <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
            {providers.google && (
              <a className="btn" href="/api/auth/google"
                style={{ width: "100%", justifyContent: "center", height: 40 }}>
                {t("Sign in with Google")}
              </a>
            )}
            {providers.saml && (
              <a className="btn" href="/api/auth/saml/login"
                style={{ width: "100%", justifyContent: "center", height: 40 }}>
                {pulseT(providers.saml.label)}
              </a>
            )}
            {providers.oidc && (
              <a className="btn" href="/api/auth/oidc"
                style={{ width: "100%", justifyContent: "center", height: 40 }}>
                {pulseT(providers.oidc.label)}
              </a>
            )}
          </div>
        )}
      </form>
    </main>
  );
}
