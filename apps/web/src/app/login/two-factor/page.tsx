"use client";
import { translate as pulseT } from "../../../i18n";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button, Logo } from "@pulse/ui";
import { api } from "@/lib/api";

// Second sign-in step. The partial token from password login waits in
// session storage for this tab only and is cleared as soon as it is used.
export default function TwoFactorLoginPage() {
  const router = useRouter();
  const [digits, setDigits] = useState(["", "", "", "", "", ""]);
  const [useBackup, setUseBackup] = useState(false);
  const [backupCode, setBackupCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    // OAuth and SSO sign-ins hand the partial token over in the URL
    // fragment. Move it into session storage and clear the fragment so
    // it does not sit in the address bar or history.
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const partial = fragment.get("partial");
    if (partial) {
      window.sessionStorage.setItem("pulse_partial_token", partial);
      window.history.replaceState(null, "", window.location.pathname);
    }
    if (!window.sessionStorage.getItem("pulse_partial_token")) {
      router.replace("/login");
      return;
    }
    setReady(true);
    inputs.current[0]?.focus();
  }, [router]);

  const submit = async (code: string) => {
    setBusy(true); setError("");
    try {
      await api("/api/2fa/verify", {
        method: "POST",
        body: JSON.stringify({
          partialToken: window.sessionStorage.getItem("pulse_partial_token"),
          code,
        }),
      });
      window.sessionStorage.removeItem("pulse_partial_token");
      router.push("/websites");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("That code did not work"));
      setDigits(["", "", "", "", "", ""]);
      inputs.current[0]?.focus();
      setBusy(false);
    }
  };

  const setDigit = (index: number, value: string) => {
    const clean = value.replace(/[^\d]/g, "");
    if (clean.length > 1) {
      const next = [...digits];
      clean.slice(0, 6).split("").forEach((digit, offset) => {
        if (index + offset < 6) next[index + offset] = digit;
      });
      setDigits(next);
      const focusAt = Math.min(5, index + clean.length);
      inputs.current[focusAt]?.focus();
      if (next.every(Boolean)) submit(next.join(""));
      return;
    }
    const next = [...digits];
    next[index] = clean;
    setDigits(next);
    if (clean && index < 5) inputs.current[index + 1]?.focus();
    if (next.every(Boolean)) submit(next.join(""));
  };

  if (!ready) return <main className="login-wrap"><div className="muted"> {pulseT("Loading")} </div></main>;

  return (
    <main className="login-wrap">
      <div className="login-card">
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 24 }}>
          <Logo size={36} />
          <span style={{ fontSize: 20, fontWeight: 700, letterSpacing: "-.01em" }}>pulse</span>
        </div>
        <h1 style={{ fontSize: 24, margin: "0 0 4px" }}> {pulseT("Two-factor sign-in")} </h1>
        <p className="muted" style={{ marginTop: 0, marginBottom: 24 }}>
          {useBackup
            ? pulseT("Enter one of your backup codes. Each code works once.")
            : pulseT("Enter the 6 digit code from your authenticator app.")}
        </p>
        {useBackup ? (
          <form onSubmit={(event) => { event.preventDefault(); submit(backupCode.trim()); }}>
            <div className="field" style={{ marginBottom: 18 }}>
              <label htmlFor="backup-code"> {pulseT("Backup code")} </label>
              <input id="backup-code" className="input" autoComplete="one-time-code"
                placeholder={pulseT("ABCD-1234")} value={backupCode}
                onChange={(event) => setBackupCode(event.target.value)} required />
            </div>
            {error && <p className="error-text" role="alert">{error}</p>}
            <Button variant="primary" type="submit" disabled={busy || !backupCode.trim()}
              style={{ width: "100%", justifyContent: "center", height: 40 }}>
              {busy ? pulseT("Checking") : pulseT("Sign in")}
            </Button>
          </form>
        ) : (
          <>
            <div style={{ display: "flex", gap: 8, marginBottom: 18 }} role="group" aria-label={pulseT("6 digit code")}>
              {digits.map((digit, index) => (
                <input key={index} ref={(node) => { inputs.current[index] = node; }}
                  className="input" inputMode="numeric" autoComplete="one-time-code"
                  aria-label={`Digit ${index + 1}`} value={digit}
                  style={{ textAlign: "center", fontSize: 20, height: 52, padding: 0 }}
                  onChange={(event) => setDigit(index, event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Backspace" && !digits[index] && index > 0) {
                      inputs.current[index - 1]?.focus();
                    }
                  }} />
              ))}
            </div>
            {error && <p className="error-text" role="alert">{error}</p>}
            <Button variant="primary" disabled={busy || digits.some((digit) => !digit)}
              onClick={() => submit(digits.join(""))}
              style={{ width: "100%", justifyContent: "center", height: 40 }}>
              {busy ? pulseT("Checking") : pulseT("Sign in")}
            </Button>
          </>
        )}
        <div style={{
          display: "flex", justifyContent: "space-between", gap: 12,
          marginTop: 18, flexWrap: "wrap",
        }}>
          <button type="button" className="btn quiet sm"
            onClick={() => { setUseBackup(!useBackup); setError(""); }}>
            {useBackup ? pulseT("Use authenticator code") : pulseT("Use a backup code")}
          </button>
          <Link className="btn quiet sm" href="/login"
            onClick={() => window.sessionStorage.removeItem("pulse_partial_token")}>
             {pulseT("Back to sign in")}
</Link>
        </div>
      </div>
    </main>
  );
}
