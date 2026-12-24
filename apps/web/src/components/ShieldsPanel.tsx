"use client";
import { translate as pulseT, translateOptions as pulseOptions } from "../i18n";
import { useCallback, useEffect, useState } from "react";
import { Plus, Shield, Trash2 } from "lucide-react";
import { Button, CustomSelect } from "@pulse/ui";
import { api } from "@/lib/api";

type ShieldRule = {
  id: string;
  kind: "ip" | "hostname" | "country" | "page";
  value: string;
  note: string | null;
  createdAt: string;
};

const KIND_OPTIONS = [
  { value: "ip", label: "IP address or range" },
  { value: "hostname", label: "Hostname" },
  { value: "country", label: "Country" },
  { value: "page", label: "Page path" },
];

const KIND_HELP: Record<ShieldRule["kind"], string> = {
  ip: "One address, like 203.0.113.7, or a range in CIDR form, like 203.0.113.0/24. This only matches when Pulse sits behind a trusted proxy that passes the real visitor address.",
  hostname: "A hostname like staging.example.com, or *.example.com to cover every subdomain.",
  country: "The two letter country code, like IN or DE. Country comes from your proxy headers, so it needs a trusted proxy too.",
  page: "A path like /admin. That page and everything under it stops counting.",
};

const KIND_LABEL: Record<ShieldRule["kind"], string> = {
  ip: "IP", hostname: "Hostname", country: "Country", page: "Page",
};

// Keep your own visits out of the numbers. Rules apply at the moment an
// event arrives, so nothing shielded is ever stored.
export function ShieldsPanel({ websiteId }: { websiteId: string }) {
  const [rules, setRules] = useState<ShieldRule[]>([]);
  const [kind, setKind] = useState<ShieldRule["kind"]>("ip");
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api<{ rules: ShieldRule[] }>(`/api/websites/${websiteId}/shields`);
      setRules(data.rules);
      setError("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : pulseT("Shield rules could not be loaded"));
    }
  }, [websiteId]);

  useEffect(() => { load(); }, [load]);

  async function add() {
    if (!value.trim() || busy) return;
    setBusy(true);
    try {
      await api(`/api/websites/${websiteId}/shields`, {
        method: "POST",
        body: JSON.stringify({ kind, value: value.trim(), note: note.trim() || undefined }),
      });
      setValue("");
      setNote("");
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : pulseT("That rule could not be saved"));
    } finally {
      setBusy(false);
    }
  }

  async function remove(rule: ShieldRule) {
    setBusy(true);
    try {
      await api(`/api/websites/${websiteId}/shields`, {
        method: "DELETE",
        body: JSON.stringify({ id: rule.id }),
      });
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : pulseT("That rule could not be removed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" aria-label={pulseT("Shield rules")}>
      <h2><Shield size={18} />  {pulseT("Shields")} </h2>
      <p>
         {pulseT("Visits that match a rule are dropped before anything is stored, so your own testing and your team do not bend the numbers. Rules take effect straight away and only apply to new visits.")}
</p>
      {error && <p role="alert">{error}</p>}
      {rules.length === 0 ? (
        <p> {pulseT("No shield rules yet. Add your office address or your staging hostname to get started.")} </p>
      ) : (
        <ul>
          {rules.map((rule) => (
            <li key={rule.id} style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <strong>{KIND_LABEL[rule.kind]}</strong>
              <code>{rule.value}</code>
              {rule.note && <span>{rule.note}</span>}
              <button className="btn quiet sm" disabled={busy}
                aria-label={`Remove shield rule ${rule.value}`}
                onClick={() => remove(rule)}>
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="field" style={{ marginBottom: 12 }}>
        <span className="field-label"> {pulseT("Shield by")} </span>
        <CustomSelect label={pulseT("Shield by")} value={kind} options={pulseOptions(KIND_OPTIONS)}
          onChange={(next) => setKind(next as ShieldRule["kind"])} />
      </div>
      <div className="field" style={{ marginBottom: 12 }}>
        <label htmlFor="shield-value"> {pulseT("Value")} </label>
        <input id="shield-value" className="input" value={value}
          onChange={(e) => setValue(e.target.value)} />
        <p>{KIND_HELP[kind]}</p>
      </div>
      <div className="field" style={{ marginBottom: 12 }}>
        <label htmlFor="shield-note"> {pulseT("Note (optional)")} </label>
        <input id="shield-note" className="input" value={note}
          onChange={(e) => setNote(e.target.value)} />
      </div>
      <Button variant="primary" disabled={busy || !value.trim()} onClick={add}>
        <Plus size={16} />  {pulseT("Add rule")}
</Button>
    </section>
  );
}
