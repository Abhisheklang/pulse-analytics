"use client";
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
      setError(`Sign out did not finish: ${
        err instanceof Error ? err.message : "the server did not answer"
      }. You may still be signed in on this device. Try again before leaving it.`);
    }
  }, [router]);
  useEffect(() => { signOut(); }, [signOut]);
  return (
    <main style={{ padding: 48, textAlign: "center" }} className="muted">
      {error ? (
        <>
          <p className="error-text" role="alert">{error}</p>
          <Button variant="primary" onClick={signOut}>Try signing out again</Button>
        </>
      ) : "Signing out"}
    </main>
  );
}
