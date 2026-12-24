"use client";
import { translate as pulseT } from "../../i18n";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "@pulse/ui";
import { api } from "@/lib/api";

// Landing page for single sign-on. The identity provider sends the user
// here with a signed token; Pulse exchanges it for a session and removes
// it from the address. When SSO is not configured, this says so plainly.
export default function SsoPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("token");
    window.history.replaceState(null, "", "/sso");
    if (!token) {
      setChecking(false);
      setError(pulseT("No sign-on token arrived with this link. Start again from your identity provider, or sign in with a username and password."));
      return;
    }
    api<{ requiresTwoFactor?: boolean; partialToken?: string }>("/api/auth/sso", {
      method: "POST", body: JSON.stringify({ token }),
    }).then((result) => {
      if (result.requiresTwoFactor && result.partialToken) {
        window.sessionStorage.setItem("pulse_partial_token", result.partialToken);
        router.push("/login/two-factor");
      } else {
        router.push("/websites");
      }
    }).catch((err) => {
      setChecking(false);
      setError(err instanceof Error ? err.message : pulseT("Single sign-on did not work"));
    });
  }, [router]);

  return (
    <main className="login-wrap">
      <div className="login-card" style={{ textAlign: "center" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, justifyContent: "center", marginBottom: 24 }}>
          <Logo size={36} />
          <span style={{ fontSize: 20, fontWeight: 700, letterSpacing: "-.01em" }}>pulse</span>
        </div>
        <h1 style={{ fontSize: 24, margin: "0 0 8px" }}> {pulseT("Single sign-on")} </h1>
        {checking ? (
          <p className="muted" role="status"> {pulseT("Checking your sign-on token")} </p>
        ) : (
          <>
            <p className="muted" role="alert">{error}</p>
            <Link className="btn primary" href="/login"> {pulseT("Sign in with username and password")} </Link>
          </>
        )}
      </div>
    </main>
  );
}
