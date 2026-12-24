"use client";
import { translate as pulseT, translateOptions as pulseOptions, getStoredLocale } from "../i18n";
import { copyText } from "./pulse-shared";
import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Link2, Plus, Share2, Trash2 } from "lucide-react";
import { Button, CustomSelect, Dialog } from "@pulse/ui";
import { api, ShareLink } from "@/lib/api";
import { ShareExtras } from "@/components/ShareExtras";

const EXPIRY_OPTIONS = [
  { value: "never", label: "Link never expires" },
  { value: "1", label: "Expires in 1 day" },
  { value: "7", label: "Expires in 7 days" },
  { value: "30", label: "Expires in 30 days" },
  { value: "90", label: "Expires in 90 days" },
];

function expiryFromChoice(choice: string) {
  if (choice === "never") return null;
  return new Date(Date.now() + Number(choice) * 86400000).toISOString();
}

function expiryText(share: ShareLink) {
  if (share.expired) return "expired";
  if (!share.expiresAt) return "never expires";
  return `expires ${new Date(share.expiresAt).toLocaleDateString(getStoredLocale(), {
    month: "short", day: "numeric", year: "numeric",
  })}`;
}

export function Toggle({ checked, onChange, label }: {
  checked: boolean; onChange: (v: boolean) => void; label: string;
}) {
  return (
    <button type="button" role="switch" aria-checked={checked} className="toggle"
      onClick={() => onChange(!checked)}>
      <span className="toggle-track" aria-hidden />
      <span>{label}</span>
    </button>
  );
}

// Share link management for one website, link, pixel or board. The endpoint
// base is the entity path, for example /api/websites/<id>.
export function ShareManager({ endpoint, entityName }: { endpoint: string; entityName: string }) {
  const [shares, setShares] = useState<ShareLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [allowFiltering, setAllowFiltering] = useState(true);
  const [theme, setTheme] = useState("system");
  const [expiry, setExpiry] = useState("never");
  const [editExpiry, setEditExpiry] = useState("keep");
  const [copied, setCopied] = useState("");
  const [editing, setEditing] = useState<ShareLink | null>(null);

  const load = useCallback(async () => {
    try {
      setShares(await api<ShareLink[]>(`${endpoint}/shares`));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load share links"));
    } finally {
      setLoading(false);
    }
  }, [endpoint]);

  useEffect(() => { load(); }, [load]);

  const create = async () => {
    setError("");
    try {
      await api(`${endpoint}/shares`, {
        method: "POST",
        body: JSON.stringify({
          name: name || `${entityName} share`,
          parameters: { allowFiltering, theme },
          expiresAt: expiryFromChoice(expiry),
        }),
      });
      setName("");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not create the share link"));
    }
  };

  const saveEdit = async () => {
    if (!editing) return;
    setError("");
    try {
      await api(`/api/share/id/${editing.id}`, {
        method: "POST",
        body: JSON.stringify({
          name: editing.name, parameters: editing.parameters,
          ...(editExpiry !== "keep" ? { expiresAt: expiryFromChoice(editExpiry) } : {}),
        }),
      });
      setEditing(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not save the share link"));
    }
  };

  const remove = async (share: ShareLink) => {
    setError("");
    try {
      await api(`/api/share/id/${share.id}`, { method: "DELETE" });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not delete the share link"));
    }
  };

  const copy = async (share: ShareLink) => {
    const url = `${window.location.origin}/share/${share.slug}`;
    if (await copyText(url)) {
      setCopied(share.id);
      setTimeout(() => setCopied(""), 2000);
    } else {
      setCopied("");
      setError(pulseT("Copy did not work in this browser. Copy this link by hand: {0}", [url]));
    }
  };

  return (
    <div>
      {error && <p className="error-text" role="alert">{error}</p>}
      {loading ? <p className="muted"> {pulseT("Loading share links")} </p>
        : !shares.length ? <p className="muted"> {pulseT("No share links yet. Anyone with a share link can view this page without signing in.")} </p>
        : shares.map((share) => (
          <div key={share.id}>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", padding: "10px 0", borderBottom: "1px solid var(--border)" }}>
            <Link2 size={16} />
            <span style={{ flex: 1, minWidth: 180 }}>
              <strong style={{ display: "block" }}>{share.name}</strong>
              <span className="muted small">/share/{share.slug}
                {share.parameters?.allowFiltering ? pulseT(" · filtering allowed") : pulseT(" · fixed view")}
                {share.parameters?.theme && share.parameters.theme !== "system" ? pulseT(" · {0} theme", [share.parameters.theme]) : ""}
                {" · "}{expiryText(share)}
                {share.hasPassword ? pulseT(" · password required") : ""}
                {share.embeddable ? pulseT(" · embeddable") : ""}
              </span>
            </span>
            <Button variant="outline" size="sm" onClick={() => copy(share)}>
              {copied === share.id ? <Check size={14} /> : <Copy size={14} />}
              {copied === share.id ? pulseT("Copied") : pulseT("Copy link")}
            </Button>
            <Button variant="quiet" size="sm" onClick={() => {
              setEditExpiry("keep");
              setEditing({ ...share, parameters: { ...share.parameters } });
            }}> {pulseT("Edit")} </Button>
            <Button variant="quiet" size="sm" onClick={() => remove(share)} aria-label={`Delete ${share.name}`}>
              <Trash2 size={14} />
            </Button>
          </div>
          <ShareExtras share={share} onChanged={load} />
          </div>
        ))}

      <h3 style={{ fontSize: 15, margin: "20px 0 8px" }}> {pulseT("New share link")} </h3>
      <div className="field" style={{ marginBottom: 10 }}>
        <label htmlFor="share-name"> {pulseT("Name")} </label>
        <input id="share-name" className="input" value={name} placeholder={`${entityName} share`}
          onChange={(e) => setName(e.target.value)} />
      </div>
      <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
        <Toggle checked={allowFiltering} onChange={setAllowFiltering} label={pulseT("Allow date and filter changes")} />
        <CustomSelect label={pulseT("Share theme")} value={theme} onChange={setTheme} options={[
          { value: "system", label: pulseT("Theme: follow viewer") },
          { value: "light", label: pulseT("Theme: light") },
          { value: "dark", label: pulseT("Theme: dark") },
        ]} />
        <CustomSelect label={pulseT("Share expiry")} value={expiry} onChange={setExpiry}
          options={pulseOptions(EXPIRY_OPTIONS)} />
      </div>
      <Button variant="primary" onClick={create}><Plus size={16} />  {pulseT("Create share link")} </Button>

      {editing && (
        <Dialog title={pulseT("Edit share link")} onClose={() => setEditing(null)}>
          <div className="field" style={{ marginBottom: 10 }}>
            <label htmlFor="share-edit-name"> {pulseT("Name")} </label>
            <input id="share-edit-name" className="input" value={editing.name}
              onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
          </div>
          <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap", marginBottom: 16 }}>
            <Toggle
              checked={Boolean(editing.parameters?.allowFiltering)}
              onChange={(v) => setEditing({ ...editing, parameters: { ...editing.parameters, allowFiltering: v } })}
              label={pulseT("Allow date and filter changes")}
            />
            <CustomSelect label={pulseT("Share theme")}
              value={editing.parameters?.theme || "system"}
              onChange={(v) => setEditing({ ...editing, parameters: { ...editing.parameters, theme: v } })}
              options={[
                { value: "system", label: pulseT("Theme: follow viewer") },
                { value: "light", label: pulseT("Theme: light") },
                { value: "dark", label: pulseT("Theme: dark") },
              ]} />
            <CustomSelect label={pulseT("Share expiry")} value={editExpiry} onChange={setEditExpiry}
              options={[
                { value: "keep", label: editing.expiresAt ? `Keep expiry (${expiryText(editing)})` : "Keep: never expires" },
                ...EXPIRY_OPTIONS,
              ]} />
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button variant="outline" onClick={() => setEditing(null)}> {pulseT("Cancel")} </Button>
            <Button variant="primary" onClick={saveEdit}> {pulseT("Save")} </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

export function ShareButton({ endpoint, entityName }: { endpoint: string; entityName: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}><Share2 size={16} />  {pulseT("Share")} </Button>
      {open && (
        <Dialog title={`Share ${entityName}`} description={pulseT("Share links are read-only. Deleting a link, or its expiry passing, stops access straight away, including for anyone already viewing it.")}
          onClose={() => setOpen(false)} width={560}>
          <ShareManager endpoint={endpoint} entityName={entityName} />
        </Dialog>
      )}
    </>
  );
}
