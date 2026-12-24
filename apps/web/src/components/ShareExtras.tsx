"use client";
import { translate as pulseT } from "../i18n";
import { copyText } from "./pulse-shared";
import { useState } from "react";
import { Check, Code2, Copy, Lock, LockOpen } from "lucide-react";
import { Button } from "@pulse/ui";
import { api, ShareLink } from "@/lib/api";

function EmbedToggle({ checked, onChange, label }: {
  checked: boolean; onChange: (value: boolean) => void; label: string;
}) {
  return (
    <button type="button" role="switch" aria-checked={checked} className="toggle"
      onClick={() => onChange(!checked)}>
      <span className="toggle-track" aria-hidden />
      <span>{label}</span>
    </button>
  );
}

// Password and embed controls for one share link, plus the embed snippet.
// Kept apart from Shares.tsx so the share manager stays as it was.
export function ShareExtras({ share, onChanged }: {
  share: ShareLink;
  onChanged: () => void;
}) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);
  const [showSnippet, setShowSnippet] = useState(false);

  const snippet = typeof window === "undefined" ? "" :
    `<iframe src="${window.location.origin}/embed/${share.slug}" width="100%" height="720" `
    + `style="border:0" loading="lazy" title="Pulse dashboard"></iframe>`;

  const update = async (body: Record<string, unknown>, message: string) => {
    setError(""); setNote("");
    try {
      await api(`/api/share/id/${share.id}`, {
        method: "POST", body: JSON.stringify(body),
      });
      setNote(message);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not update this share link"));
    }
  };

  const setSharePassword = async () => {
    if (password.length < 8) {
      setError(pulseT("Use a password of at least 8 characters"));
      return;
    }
    await update(
      { password },
      "Password set. Anyone opening this link must enter it first, and earlier access ends.",
    );
    setPassword("");
  };

  const copySnippet = async () => {
    if (await copyText(snippet)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } else {
      setCopied(false);
      setShowSnippet(true);
    }
  };

  return (
    <div style={{
      padding: "10px 0 14px", borderBottom: "1px solid var(--border)",
      display: "grid", gap: 10,
    }}>
      {error && <p className="error-text" role="alert" style={{ margin: 0 }}>{error}</p>}
      {note && <p className="muted small" role="status" style={{ margin: 0 }}>{note}</p>}

      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        {share.hasPassword ? <Lock size={15} /> : <LockOpen size={15} />}
        <span className="small" style={{ minWidth: 150 }}>
          {share.hasPassword ? pulseT("Password required") : pulseT("No password")}
        </span>
        <input className="input" type="password" value={password}
          aria-label={`New password for ${share.name}`}
          placeholder={share.hasPassword ? pulseT("New password") : pulseT("Set a password")}
          autoComplete="new-password" style={{ width: 190 }}
          onChange={(event) => setPassword(event.target.value)} />
        <Button variant="outline" size="sm" onClick={setSharePassword}>
          {share.hasPassword ? pulseT("Change password") : pulseT("Set password")}
        </Button>
        {share.hasPassword && (
          <Button variant="quiet" size="sm" onClick={() => update(
            { password: null },
            "Password removed. Anyone with the link can open it again.",
          )}>
             {pulseT("Remove password")}
</Button>
        )}
      </div>

      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <EmbedToggle checked={Boolean(share.embeddable)}
          label={pulseT("Allow embedding on other sites")}
          onChange={(value) => update(
            { embeddable: value },
            value
              ? "Embedding is on. Paste the snippet into a page to show this dashboard there."
              : "Embedding is off. Embedded copies stop loading.",
          )} />
        {share.embeddable && !share.hasPassword && (
          <>
            <Button variant="outline" size="sm" onClick={copySnippet}>
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? pulseT("Copied") : pulseT("Copy embed snippet")}
            </Button>
            <Button variant="quiet" size="sm" onClick={() => setShowSnippet(!showSnippet)}>
              <Code2 size={14} /> {showSnippet ? pulseT("Hide snippet") : pulseT("Show snippet")}
            </Button>
          </>
        )}
        {share.embeddable && share.hasPassword && (
          <span className="muted small">
             {pulseT("Embedded views cannot ask for the password, so this share will not load in a frame while a password is set. Remove the password to embed it.")}
</span>
        )}
      </div>

      {showSnippet && share.embeddable && !share.hasPassword && (
        <code style={{
          display: "block", background: "var(--sunken)", padding: "10px 12px",
          borderRadius: 10, fontSize: 12, overflowX: "auto", whiteSpace: "pre",
        }}>{snippet}</code>
      )}
    </div>
  );
}
