"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
export default function LogoutPage() {
  const router = useRouter();
  useEffect(() => {
    api("/api/auth/logout", { method: "POST" }).catch(() => undefined).then(() => router.push("/login"));
  }, [router]);
  return <main style={{ padding: 48, textAlign: "center" }} className="muted">Signing out</main>;
}
