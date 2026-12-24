"use client";
import { copyText, COPY_FAILED } from "./pulse-shared";
import { formatDateTime } from "@/i18n";
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Copy, SearchCheck, TriangleAlert } from "lucide-react";
import { Button } from "@pulse/ui";
import { api } from "@/lib/api";
import { Toggle } from "./Shares";

type VerifyResult = {
  verdict: string;
  checkedUrl: string;
  httpStatus: number | null;
  fetchError: string | null;
  scriptFound: boolean;
  websiteIdMatches: boolean;
  otherWebsiteId: string | null;
  gtmFound: boolean;
  eventsLastDay: number;
  lastEventAt: string | null;
  lastEventHostname: string | null;
};

const VERDICT_TEXT: Record<string, string> = {
  installed: "The tracker is on the page and events are arriving. You are set.",
  "script-found-no-events": "The tracker tag is on the page, but no events arrived in the last day. Visit the site once, then check again. Ad blockers and consent tools can also hold the tag back.",
  "wrong-website-id": "A Pulse tag is on the page, but it carries a different website id, so its events land in another website.",
  "gtm-found-check-tag": "Google Tag Manager is on the page but the Pulse tag was not in the page itself. That is normal when the tag lives inside GTM. Visit the site and watch for events below.",
  "not-found": "No Pulse tag was found on that page. Add the snippet to the page head, or use the Google Tag Manager tag below.",
  "not-a-web-page": "That address did not return a web page, so there was nothing to inspect.",
  "fetch-failed": "The page could not be fetched from here. Check the address, then try again.",
};

export function VerifyInstallPanel({ websiteId, domain }: {
  websiteId: string; domain: string | null;
}) {
  const [url, setUrl] = useState(domain ? `https://${domain}` : "");
  const [result, setResult] = useState<VerifyResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function check() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const data = await api<VerifyResult>(`/api/websites/${websiteId}/verify-install`, {
        method: "POST",
        body: JSON.stringify({ url: url.trim() || undefined }),
      });
      setResult(data);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The check could not run");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" aria-label="Check installation">
      <h2><SearchCheck size={18} /> Check installation</h2>
      <p>
        Pulse fetches the page, looks for the tracker tag, and checks
        whether events have been arriving.
      </p>
      <div className="field" style={{ marginBottom: 12 }}>
        <label htmlFor="verify-url">Page address</label>
        <input id="verify-url" className="input" value={url}
          onChange={(e) => setUrl(e.target.value)} />
      </div>
      <Button variant="primary" disabled={busy} onClick={check}>
        {busy ? "Checking..." : "Check this page"}
      </Button>
      {error && <p role="alert">{error}</p>}
      {result && (
        <div style={{ marginTop: 12 }}>
          <p>
            {result.verdict === "installed"
              ? <CheckCircle2 size={16} /> : <TriangleAlert size={16} />}{" "}
            {VERDICT_TEXT[result.verdict] || result.verdict}
          </p>
          <ul>
            <li>Checked {result.checkedUrl}
              {result.httpStatus ? ` (HTTP ${result.httpStatus})` : ""}</li>
            <li>Tracker tag: {result.websiteIdMatches
              ? "found with this website id"
              : result.scriptFound ? "found, but not with this website id" : "not found"}</li>
            <li>Events in the last day: {result.eventsLastDay.toLocaleString()}</li>
            <li>Last event: {result.lastEventAt
              ? `${formatDateTime(result.lastEventAt)}${result.lastEventHostname ? ` from ${result.lastEventHostname}` : ""}`
              : "none yet"}</li>
            {result.fetchError && <li>Fetch problem: {result.fetchError}</li>}
          </ul>
        </div>
      )}
    </section>
  );
}

type GtmSnippet = { tag: string; steps: string[]; notes: string[] };

export function GtmInstallPanel({ websiteId }: { websiteId: string }) {
  const [snippet, setSnippet] = useState<GtmSnippet | null>(null);
  const [hashRouting, setHashRouting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      const data = await api<GtmSnippet>(
        `/api/websites/${websiteId}/gtm-snippet?origin=${encodeURIComponent(origin)}&hashRouting=${hashRouting}`,
      );
      setSnippet(data);
      setError("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The GTM tag could not be loaded");
    }
  }, [websiteId, hashRouting]);

  useEffect(() => { load(); }, [load]);

  async function copy() {
    if (!snippet) return;
    if (await copyText(snippet.tag)) { setCopied(true); setError(""); }
    else { setCopied(false); setError(COPY_FAILED); }
  }

  return (
    <section className="card" aria-label="Install with Google Tag Manager">
      <h2>Install with Google Tag Manager</h2>
      <p>
        If your site already runs Google Tag Manager, add Pulse as a custom
        HTML tag instead of editing the page.
      </p>
      <Toggle checked={hashRouting} onChange={setHashRouting}
        label="My site routes with the hash, like #/settings" />
      {error && <p role="alert">{error}</p>}
      {snippet && (
        <>
          <ol>
            {snippet.steps.map((step) => <li key={step}>{step}</li>)}
          </ol>
          <pre style={{ overflowX: "auto" }}>{snippet.tag}</pre>
          <Button variant="outline" onClick={copy}>
            <Copy size={16} /> {copied ? "Copied" : "Copy tag"}
          </Button>
          {snippet.notes.map((note) => <p key={note}>{note}</p>)}
        </>
      )}
    </section>
  );
}
