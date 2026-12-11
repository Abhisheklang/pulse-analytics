"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Logo } from "@pulse/ui";
import { api } from "@/lib/api";
export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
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
      setError(err instanceof Error ? err.message : "Could not sign in");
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
        <h1 style={{ fontSize: 24, margin: "0 0 4px" }}>Welcome back</h1>
        <p className="muted" style={{ marginTop: 0, marginBottom: 24 }}>Sign in to see how your sites are doing.</p>
        <div className="field" style={{ marginBottom: 14 }}>
          <label htmlFor="username">Username</label>
          <input id="username" className="input" value={username} autoComplete="username"
            onChange={(e) => setUsername(e.target.value)} required />
        </div>
        <div className="field" style={{ marginBottom: 18 }}>
          <label htmlFor="password">Password</label>
          <input id="password" className="input" type="password" value={password} autoComplete="current-password"
            onChange={(e) => setPassword(e.target.value)} required />
        </div>
        {error && <p className="error-text" role="alert">{error}</p>}
        <Button variant="primary" type="submit" disabled={busy} style={{ width: "100%", justifyContent: "center", height: 40 }}>
          {busy ? "Signing in" : "Sign in"}
        </Button>
      </form>
    </main>
  );
}
