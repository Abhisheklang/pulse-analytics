"use client";
import { translate as pulseT, translateOptions as pulseOptions } from "../i18n";
import { useEffect, useState } from "react";
import { CustomSelect } from "@pulse/ui";
import { formatDateTime, useT } from "@/i18n";

export const PULSE_VERSION = "1.2.10";

/* Copies text and reports whether it really worked. The async clipboard
   API needs a secure origin, which a self-hosted install on plain HTTP
   or a LAN address may not have, so fall back to a temporary textarea
   and only claim success when one of the two actually copied. */
export async function copyText(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    /* Fall through to the textarea path. */
  }
  try {
    const area = document.createElement("textarea");
    area.value = value;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export const COPY_FAILED = "Copy did not work in this browser. Select the text and copy it by hand.";

/* Placeholder rows while a screen loads. Empty states render only
   after loading finishes, never as a flash on the way in. */
export function SkeletonRows({ rows = 4, label }: { rows?: number; label?: string }) {
  const t = useT();
  return (
    <div className="skeleton-rows" role="status" aria-label={label || t("Loading")}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton"
          style={{ height: 18, width: `${92 - (i % 3) * 14}%` }} />
      ))}
    </div>
  );
}

export function SkeletonBlock({ height = 220, label }: { height?: number; label?: string }) {
  const t = useT();
  return <div className="skeleton" role="status" aria-label={label || t("Loading")}
    style={{ height, width: "100%" }} />;
}

export function PageHead({ title, description, actions }: {
  title: string; description: string; actions?: React.ReactNode;
}) {
  const t = useT();
  return (
    <div className="page-header">
      <div><h1>{t(title)}</h1><p>{t(description)}</p></div>
      {actions && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          {actions}
        </div>
      )}
    </div>
  );
}

const PERIOD_OPTIONS = [
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
];

export function PeriodPicker({ value, onChange }: {
  value: string; onChange: (value: string) => void;
}) {
  const t = useT();
  return (
    <CustomSelect label={t("Period")} value={value}
      options={PERIOD_OPTIONS.map((o) => ({ ...o, label: t(o.label) }))}
      onChange={onChange} minWidth={160} align="right" />
  );
}

const CHANNEL_OPTIONS = [
  { value: "webhook", label: "Webhook" },
  { value: "slack", label: "Slack" },
  { value: "discord", label: "Discord" },
  { value: "telegram", label: "Telegram" },
  { value: "email", label: "Email" },
];

export function channelLabel(channel: string) {
  return CHANNEL_OPTIONS.find((option) => option.value === channel)?.label || channel;
}

export type ChannelState = { channel: string; channelTarget: string; channelSecret: string };

export function ChannelFields({ value, onChange, idPrefix }: {
  value: ChannelState;
  onChange: (next: ChannelState) => void;
  idPrefix: string;
}) {
  const targetLabel = value.channel === "email" ? "Email address"
    : value.channel === "telegram" ? "Telegram chat id"
      : value.channel === "slack" ? "Slack webhook URL"
        : value.channel === "discord" ? "Discord webhook URL" : "Webhook URL";
  const targetPlaceholder = value.channel === "email" ? "you@example.com"
    : value.channel === "telegram" ? "-1001234567890" : "https://example.com/hook";
  return (
    <>
      <div className="field" style={{ marginBottom: 12 }}>
        <span className="field-label"> {pulseT("Deliver by")} </span>
        <CustomSelect label={pulseT("Delivery channel")} value={value.channel}
          options={pulseOptions(CHANNEL_OPTIONS)}
          onChange={(channel) => onChange({ ...value, channel })} />
      </div>
      <div className="field" style={{ marginBottom: 12 }}>
        <label htmlFor={`${idPrefix}-target`}>{targetLabel}</label>
        <input id={`${idPrefix}-target`} className="input" value={value.channelTarget}
          placeholder={targetPlaceholder}
          onChange={(e) => onChange({ ...value, channelTarget: e.target.value })} />
      </div>
      {(value.channel === "telegram" || value.channel === "webhook") && (
        <div className="field" style={{ marginBottom: 12 }}>
          <label htmlFor={`${idPrefix}-secret`}>
            {value.channel === "telegram" ? pulseT("Bot token") : pulseT("Signing secret (optional)")}
          </label>
          <input id={`${idPrefix}-secret`} className="input" type="password"
            value={value.channelSecret} autoComplete="off"
            placeholder={value.channel === "telegram" ? "123456:ABC..." : pulseT("Used to sign deliveries")}
            onChange={(e) => onChange({ ...value, channelSecret: e.target.value })} />
          <p className="muted small" style={{ marginBottom: 0 }}>
            {value.channel === "telegram"
              ? pulseT("Stored on the server and never shown again.")
              : pulseT("Deliveries carry an x-pulse-signature header when a secret is set.")}
          </p>
        </div>
      )}
    </>
  );
}

export function fmtDate(value: string | null | undefined) {
  return value ? formatDateTime(value) : "Never";
}

export function changeText(value: number, prev: number) {
  if (!prev) return value ? "new" : "no change";
  const pct = Math.round(((value - prev) / prev) * 1000) / 10;
  return `${pct >= 0 ? "+" : ""}${pct}%`;
}

export function Notice({ text }: { text: string }) {
  /* Always mounted so screen readers hear the text when it appears. */
  return (
    <p className="small" role="status" aria-live="polite"
      style={text ? { margin: "0 0 16px" } : { margin: 0, height: 0, overflow: "hidden" }}>
      {text}
    </p>
  );
}

/* Date and time that follows the saved language and time format, for
   server-rendered pages (status) where storage is not available during
   the first render. */
export function LocalDateTime({ value }: { value: string | number }) {
  const [text, setText] = useState("");
  useEffect(() => {
    const update = () => setText(formatDateTime(value));
    update();
    window.addEventListener("pulse-time-format-change", update);
    window.addEventListener("pulse-language-change", update);
    return () => {
      window.removeEventListener("pulse-time-format-change", update);
      window.removeEventListener("pulse-language-change", update);
    };
  }, [value]);
  return <time dateTime={new Date(value).toISOString()}>{text || new Date(value).toISOString().slice(0, 16).replace("T", " ")}</time>;
}

/* Arrow key movement for tab strips: Left and Right move between tabs
   and select the tab landed on, Home and End jump to the ends. */
export function tabListKeyDown(event: React.KeyboardEvent<HTMLElement>) {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  const tabs = [...event.currentTarget.querySelectorAll<HTMLElement>("[role='tab']")];
  const index = tabs.indexOf(document.activeElement as HTMLElement);
  if (index < 0 || !tabs.length) return;
  event.preventDefault();
  const next = event.key === "Home" ? 0
    : event.key === "End" ? tabs.length - 1
      : (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
  tabs[next].focus();
  tabs[next].click();
}
