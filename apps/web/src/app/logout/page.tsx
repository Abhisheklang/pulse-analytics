"use client";
import { translate as pulseT } from "../../i18n";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@pulse/ui";
import { api } from "@/lib/api";

export default function LogoutPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const signOut = useCallback(async () => {
    setError("");
    try {
      await api("/api/auth/logout", { method: "POST" });
      router.push("/login");
    } catch (err) {
      setError(pulseT("Sign out did not finish: {0}. You may still be signed in on this device. Try again before leaving it.", [err instanceof Error ? err.message : "the server did not answer"]));
    }
  }, [router]);
  useEffect(() => { signOut(); }, [signOut]);
  return (
    <main style={{ padding: 48, textAlign: "center" }} className="muted">
      {error ? (
        <>
          <p className="error-text" role="alert">{error}</p>
          <Button variant="primary" onClick={signOut}> {pulseT("Try signing out again")} </Button>
        </>
      ) : pulseT("Signing out")}
    </main>
  );
}
