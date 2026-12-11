"use client";
import { CustomSelect } from "@pulse/ui";

export function PageHead({ title, description, actions }: {
  title: string; description: string; actions?: React.ReactNode;
}) {
  return (
    <div className="page-header">
      <div><h1>{title}</h1><p>{description}</p></div>
      {actions && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          {actions}
        </div>
      )}
    </div>
  );
}

export const PERIOD_OPTIONS = [
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
];

export function PeriodPicker({ value, onChange }: {
  value: string; onChange: (value: string) => void;
}) {
  return (
    <CustomSelect label="Period" value={value} options={PERIOD_OPTIONS}
      onChange={onChange} minWidth={160} align="right" />
  );
}

export const CHANNEL_OPTIONS = [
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
        <label>Deliver by</label>
        <CustomSelect label="Delivery channel" value={value.channel}
          options={CHANNEL_OPTIONS}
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
            {value.channel === "telegram" ? "Bot token" : "Signing secret (optional)"}
          </label>
          <input id={`${idPrefix}-secret`} className="input" type="password"
            value={value.channelSecret} autoComplete="off"
            placeholder={value.channel === "telegram" ? "123456:ABC..." : "Used to sign deliveries"}
            onChange={(e) => onChange({ ...value, channelSecret: e.target.value })} />
          <p className="muted small" style={{ marginBottom: 0 }}>
            {value.channel === "telegram"
              ? "Stored on the server and never shown again."
              : "Deliveries carry an x-pulse-signature header when a secret is set."}
          </p>
        </div>
      )}
    </>
  );
}

export function fmtDate(value: string | null | undefined) {
  return value ? new Date(value).toLocaleString() : "Never";
}

export function changeText(value: number, prev: number) {
  if (!prev) return value ? "new" : "no change";
  const pct = Math.round(((value - prev) / prev) * 1000) / 10;
  return `${pct >= 0 ? "+" : ""}${pct}%`;
}

export function Notice({ text }: { text: string }) {
  if (!text) return null;
  return <p className="small" role="status" style={{ margin: "0 0 16px" }}>{text}</p>;
}
