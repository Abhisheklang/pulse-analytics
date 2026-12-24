"use client";
import { translate as pulseT } from "../../../../i18n";
import { formatTime, translateServerMessage } from "@/i18n";
import Link from "next/link";
import { use, useEffect, useState } from "react";
import { Button } from "@pulse/ui";
import { api, Website } from "@/lib/api";
import { PageHead, Notice } from "@/components/pulse-shared";
import { LoadError } from "@/components/Reports";

// Test console: fires sample hits at the real collection endpoint for one
// website, so setup can be checked end to end before the tracker ships.
export default function ConsolePage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  const [site, setSite] = useState<Website | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState("");

  useEffect(() => {
    api<Website>(`/api/websites/${websiteId}`).then(setSite)
      .catch((err) => setError(err instanceof Error ? err.message : pulseT("Could not load this website")));
  }, [websiteId]);

  const send = async (label: string, payload: Record<string, unknown>) => {
    setBusy(label); setError(""); setNotice("");
    try {
      const res = await fetch("/api/send", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type: "event",
          payload: {
            website: websiteId,
            hostname: site?.domain || window.location.hostname,
            language: navigator.language,
            screen: `${window.screen.width}x${window.screen.height}`,
            title: pulseT("Pulse test console"),
            ...payload,
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(translateServerMessage(data?.error?.message || "Request failed"));
      const line = `${formatTime(new Date())} ${label} accepted`;
      setLog((rows) => [line, ...rows].slice(0, 12));
      setNotice(pulseT("{0} sent. It should appear in Realtime and the overview within a few seconds.", [label]));
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("The test hit was not accepted"));
    } finally { setBusy(""); }
  };

  return (
    <>
      <PageHead title={pulseT("Test console")}
        description={site
          ? `Send sample hits to ${site.name} through the real collection endpoint and watch them land.`
          : "Send sample hits through the real collection endpoint and watch them land."}
        actions={(
          <>
            <Link className="btn outline" href={`/websites/${websiteId}/realtime`}> {pulseT("Open realtime")} </Link>
            <Link className="btn outline" href={`/settings/websites/${websiteId}`}> {pulseT("Website settings")} </Link>
          </>
        )} />
      <LoadError error={error} onRetry={() => window.location.reload()} />
      <Notice text={notice} />
      <section className="card" aria-label={pulseT("Send test hits")} style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Sample hits")} </h2>
        <p className="muted small">
           {pulseT("These count as real traffic for this website, from this browser. Use them to check collection, then reset statistics from website settings if you want a clean start.")}
</p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Button variant="primary" disabled={Boolean(busy)}
            onClick={() => send("Pageview", { url: "/test-console" })}>
             {pulseT("Send pageview")}
</Button>
          <Button variant="outline" disabled={Boolean(busy)}
            onClick={() => send("Custom event", {
              url: "/test-console", name: "test-event", data: { source: "console" },
            })}>
             {pulseT("Send custom event")}
</Button>
          <Button variant="outline" disabled={Boolean(busy)}
            onClick={() => send("Revenue event", {
              url: "/test-console/checkout", name: "purchase",
              data: { revenue: 49, currency: "USD" },
            })}>
             {pulseT("Send revenue event")}
</Button>
        </div>
      </section>
      <section className="card" aria-label={pulseT("Console log")}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Sent from this console")} </h2>
        {log.length ? (
          <ul className="timeline">
            {log.map((line, index) => (
              <li key={`${line}-${index}`}>
                <span className="timeline-dot event" aria-hidden />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        ) : <div className="empty"> {pulseT("Nothing sent yet.")} </div>}
      </section>
    </>
  );
}
