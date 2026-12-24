"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Check, Copy, KeyRound, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { Button, CustomSelect, Dialog } from "@pulse/ui";
import { api, Me, Website } from "@/lib/api";
import { PageHead, Notice, fmtDate, copyText, COPY_FAILED, PULSE_VERSION } from "./pulse-shared";
import {
  getTimeFormat, setTimeFormat as storeTimeFormat, localeNames, locales,
  useLanguage, useT, type Locale, type TimeFormat,
} from "@/i18n";
import { LoadError } from "./Reports";
import { ShareManager, Toggle } from "./Shares";

export type TwoFactorStatus = {
  enabled: boolean; pending: boolean; required: boolean;
  requiredBy: string[]; backupCodesLeft: number; confirmedAt: string | null;
};

const APPEARANCE_OPTIONS = [
  { value: "midnight", label: "Midnight indigo", color: "#4f46e5", chart: "#6366f1", chartSecond: "#a855f7" },
  { value: "teal", label: "Teal", color: "#0f766e", chart: "#14b8a6", chartSecond: "#06b6d4" },
  { value: "amber", label: "Amber", color: "#b45309", chart: "#f59e0b", chartSecond: "#f97316" },
  { value: "rose", label: "Rose", color: "#be123c", chart: "#f43f5e", chartSecond: "#ec4899" },
];

export function applyAppearance() {
  if (typeof window === "undefined") return;
  const theme = window.localStorage.getItem("pulse_theme") || "system";
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  const appearance = window.localStorage.getItem("pulse_appearance") || "midnight";
  const option = APPEARANCE_OPTIONS.find((item) => item.value === appearance)
    || APPEARANCE_OPTIONS[0];
  /* Charts follow the accent on every screen, midnight included. */
  document.documentElement.style.setProperty("--chart-primary", option.chart);
  document.documentElement.style.setProperty("--chart-secondary", option.chartSecond);
  if (appearance !== "midnight") {
    document.documentElement.style.setProperty("--primary", option.color);
    /* Accent colours are deep enough for white button text in both themes. */
    document.documentElement.style.setProperty("--on-primary", "#ffffff");
    document.documentElement.style.setProperty("--primary-hover", option.color);
    document.documentElement.style.setProperty("--primary-soft",
      `color-mix(in srgb, ${option.color} 13%, transparent)`);
  } else {
    document.documentElement.style.removeProperty("--primary");
    document.documentElement.style.removeProperty("--on-primary");
    document.documentElement.style.removeProperty("--primary-hover");
    document.documentElement.style.removeProperty("--primary-soft");
  }
}

const TIMEZONES = [
  "local", "UTC", "Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Tokyo",
  "Europe/London", "Europe/Berlin", "America/New_York", "America/Chicago",
  "America/Denver", "America/Los_Angeles", "Australia/Sydney", "Pacific/Auckland",
];

function PreferenceRow({ label, hint, value, options, onChange, onReset }: {
  label: string; hint: string; value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void; onReset: () => void;
}) {
  const t = useT();
  return (
    <div style={{
      display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center",
      padding: "14px 0", borderBottom: "1px solid var(--border)",
    }}>
      <div style={{ flex: 1, minWidth: 220 }}>
        <strong>{label}</strong>
        <div className="muted small">{hint}</div>
      </div>
      <CustomSelect label={label} value={value} options={options}
        onChange={onChange} minWidth={210} align="right" />
      <Button variant="quiet" size="sm" onClick={onReset}>{t("Reset")}</Button>
    </div>
  );
}

export function PreferencesView() {
  const t = useT();
  const { locale, setLocale } = useLanguage();
  const [range, setRange] = useState("30d");
  const [timezone, setTimezone] = useState("local");
  const [timeFormat, setTimeFormat] = useState<TimeFormat>("language");
  const [theme, setTheme] = useState("system");
  const [appearance, setAppearance] = useState("midnight");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setRange(window.localStorage.getItem("pulse_default_range") || "30d");
    setTimezone(window.localStorage.getItem("pulse_timezone") || "local");
    setTimeFormat(getTimeFormat());
    setTheme(window.localStorage.getItem("pulse_theme") || "system");
    setAppearance(window.localStorage.getItem("pulse_appearance") || "midnight");
  }, []);

  const save = (key: string, value: string, setter: (v: string) => void, label: string) => {
    setter(value);
    if (value === "local" && key === "pulse_timezone") window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
    applyAppearance();
    setNotice(`${t(label)}: ${t("Done")}.`);
  };
  const saveTimeFormat = (value: string) => {
    const next = value as TimeFormat;
    setTimeFormat(next);
    storeTimeFormat(next);
    setNotice(`${t("Time format")}: ${t("Done")}.`);
  };
  const saveLanguage = (value: string) => {
    setLocale(value as Locale);
    setNotice(`${t("Language")}: ${t("Done")}.`);
  };
  const rangeOptions = [
    { value: "today", label: "Today" }, { value: "24h", label: "Last 24 hours" },
    { value: "7d", label: "Last 7 days" }, { value: "30d", label: "Last 30 days" },
    { value: "90d", label: "Last 90 days" }, { value: "12month", label: "Last 12 months" },
  ].map((o) => ({ ...o, label: t(o.label) }));

  return (
    <>
      <PageHead title="Preferences"
        description="How Pulse looks and reads in this browser. These choices are stored on this device, not on the server." />
      <Notice text={notice} />
      <section className="card" aria-label={t("Preferences")}>
        <PreferenceRow label={t("Default date range")}
          hint={t("The range analytics screens open with when the address has no range.")}
          value={range} options={rangeOptions}
          onChange={(value) => save("pulse_default_range", value, setRange, "Default date range")}
          onReset={() => save("pulse_default_range", "30d", setRange, "Default date range")} />
        <PreferenceRow label={t("Timezone")}
          hint={t("Days and hours in reports are grouped in this timezone.")}
          value={timezone}
          options={TIMEZONES.map((zone) => ({
            value: zone, label: zone === "local" ? t("Your timezone") : zone.replace(/_/g, " "),
          }))}
          onChange={(value) => save("pulse_timezone", value, setTimezone, "Timezone")}
          onReset={() => save("pulse_timezone", "local", setTimezone, "Timezone")} />
        <PreferenceRow label={t("Time format")}
          hint={t("How clock times are written where Pulse shows them.")}
          value={timeFormat}
          options={[
            { value: "language", label: t("Follow language") },
            { value: "12h", label: t("12 hour") }, { value: "24h", label: t("24 hour") },
          ]}
          onChange={saveTimeFormat}
          onReset={() => saveTimeFormat("language")} />
        <PreferenceRow label={t("Language")}
          hint={t("Navigation, settings and common actions use this language. Some screens are still in English.")}
          value={locale}
          options={locales.map((code) => ({ value: code, label: localeNames[code] }))}
          onChange={saveLanguage}
          onReset={() => saveLanguage("en")} />
        <PreferenceRow label={t("Theme")}
          hint={t("Light, dark, or whatever this device is set to.")}
          value={theme}
          options={[
            { value: "system", label: t("System") }, { value: "light", label: t("Light") },
            { value: "dark", label: t("Dark") },
          ]}
          onChange={(value) => save("pulse_theme", value, setTheme, "Theme")}
          onReset={() => save("pulse_theme", "system", setTheme, "Theme")} />
        <PreferenceRow label={t("Accent colour")}
          hint={t("The main colour for buttons, links and charts.")}
          value={appearance}
          options={APPEARANCE_OPTIONS.map(({ value, label }) => ({ value, label }))}
          onChange={(value) => save("pulse_appearance", value, setAppearance, "Accent colour")}
          onReset={() => save("pulse_appearance", "midnight", setAppearance, "Accent colour")} />
        <p className="muted small" style={{ marginBottom: 0 }}>Pulse {PULSE_VERSION}</p>
      </section>
    </>
  );
}

export function ProfileView() {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<Me>("/api/me").then(setMe)
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load your profile"));
  }, []);
  const roleLabel = me?.role === "admin" ? "Admin"
    : me?.role === "view-only" ? "View only" : "User";
  return (
    <>
      <PageHead title="Profile" description="Your account on this Pulse install." />
      <LoadError error={error} onRetry={() => window.location.reload()} />
      <section className="card" aria-label="Profile" style={{ maxWidth: 640 }}>
        {me ? (
          <dl className="kv-grid" style={{ margin: 0 }}>
            <div><dt>Username</dt><dd>{me.username}</dd></div>
            <div><dt>Display name</dt><dd>{me.displayName || "Not set"}</dd></div>
            <div><dt>Role</dt><dd>{roleLabel}</dd></div>
            <div><dt>Password</dt><dd>{me.passwordChangeRequired ? "Change required" : "Set"}</dd></div>
          </dl>
        ) : <div className="empty">Loading profile</div>}
        <p className="muted small">
          Username and role are managed by an admin. Password and two-factor
          sign-in live under <Link href="/settings/security" style={{ textDecoration: "underline" }}>Security</Link>.
        </p>
      </section>
    </>
  );
}

// Setup flow shared by the Security screen and the forced setup dialog.
// The secret is shown for manual entry in an authenticator app, with the
// setup address to copy. Backup codes appear once, after confirmation.
export function TwoFactorSetupFlow({ onDone, onCancel }: {
  onDone: () => void; onCancel?: () => void;
}) {
  const [secret, setSecret] = useState("");
  const [otpauthUrl, setOtpauthUrl] = useState("");
  const [code, setCode] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState("");

  const start = useCallback(async () => {
    setError("");
    try {
      const result = await api<{ secret: string; otpauthUrl: string }>(
        "/api/2fa/setup/initiate", { method: "POST", body: JSON.stringify({}) });
      setSecret(result.secret);
      setOtpauthUrl(result.otpauthUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start setup");
    }
  }, []);
  useEffect(() => { start(); }, [start]);

  const confirm = async () => {
    setBusy(true); setError("");
    try {
      const result = await api<{ backupCodes: string[] }>("/api/2fa/setup/confirm", {
        method: "POST", body: JSON.stringify({ code: code.trim() }),
      });
      setBackupCodes(result.backupCodes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "That code did not work");
    } finally { setBusy(false); }
  };

  const copy = async (value: string, label: string) => {
    if (await copyText(value)) { setCopied(label); setError(""); }
    else { setCopied(""); setError(COPY_FAILED); }
  };

  if (backupCodes.length) {
    return (
      <div>
        <p><strong>Two-factor sign-in is on.</strong></p>
        <p className="muted small">
          Save these backup codes somewhere safe. Each one works once if you
          lose your authenticator, and they will not be shown again.
        </p>
        <div className="card" style={{ background: "var(--sunken)", padding: 16, marginBottom: 14 }}>
          <code style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, fontSize: 15 }}>
            {backupCodes.map((item) => <span key={item}>{item}</span>)}
          </code>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Button variant="outline" onClick={() => copy(backupCodes.join("\n"), "codes")}>
            {copied === "codes" ? <Check size={15} /> : <Copy size={15} />} Copy codes
          </Button>
          <Button variant="primary" onClick={onDone}>Done</Button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <p className="muted small" style={{ marginTop: 0 }}>
        Add this secret to your authenticator app as a time-based code, then
        enter the 6 digit code it shows.
      </p>
      {secret ? (
        <>
          <div className="field" style={{ marginBottom: 10 }}>
            <label htmlFor="totp-secret">Setup secret</label>
            <div style={{ display: "flex", gap: 8 }}>
              <input id="totp-secret" className="input" readOnly value={secret}
                style={{ fontFamily: "ui-monospace, monospace", letterSpacing: 1 }} />
              <Button variant="outline" onClick={() => copy(secret, "secret")}>
                {copied === "secret" ? <Check size={15} /> : <Copy size={15} />} Copy
              </Button>
            </div>
          </div>
          <div className="field" style={{ marginBottom: 14 }}>
            <label htmlFor="totp-url">Setup address</label>
            <div style={{ display: "flex", gap: 8 }}>
              <input id="totp-url" className="input" readOnly value={otpauthUrl} />
              <Button variant="outline" onClick={() => copy(otpauthUrl, "url")}>
                {copied === "url" ? <Check size={15} /> : <Copy size={15} />} Copy
              </Button>
            </div>
            <p className="muted small">Some apps accept this address directly when you add an account.</p>
          </div>
          <div className="field" style={{ marginBottom: 14, maxWidth: 220 }}>
            <label htmlFor="totp-code">6 digit code</label>
            <input id="totp-code" className="input" inputMode="numeric" autoComplete="one-time-code"
              placeholder="123456" value={code}
              onChange={(event) => setCode(event.target.value.replace(/[^\d]/g, "").slice(0, 6))} />
          </div>
        </>
      ) : <div className="empty">Preparing your secret</div>}
      {error && <p className="error-text" role="alert">{error}</p>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Button variant="primary" disabled={busy || code.length !== 6} onClick={confirm}>
          {busy ? "Checking" : "Confirm and turn on"}
        </Button>
        {onCancel && (
          <Button variant="quiet" onClick={async () => {
            try {
              await api("/api/2fa/setup/cancel", { method: "POST", body: JSON.stringify({}) });
              onCancel();
            } catch (err) {
              setError(`Setup could not be cancelled: ${
                err instanceof Error ? err.message : "the server did not answer"}. The pending secret may still be active.`);
            }
          }}>Cancel setup</Button>
        )}
      </div>
    </div>
  );
}

export function SecurityView() {
  const [status, setStatus] = useState<TwoFactorStatus | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [setupOpen, setSetupOpen] = useState(false);
  const [disableOpen, setDisableOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [disablePassword, setDisablePassword] = useState("");
  const [disableCode, setDisableCode] = useState("");

  const load = useCallback(async () => {
    try {
      setStatus(await api<TwoFactorStatus>("/api/2fa/status"));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load security settings");
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const changePassword = async () => {
    setError(""); setNotice("");
    if (newPassword.length < 8) { setError("New password must be at least 8 characters"); return; }
    if (newPassword !== confirmPassword) { setError("The new passwords do not match"); return; }
    try {
      await api("/api/me/password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setPasswordOpen(false);
      setCurrentPassword(""); setNewPassword(""); setConfirmPassword("");
      setNotice("Password changed. Other signed-in sessions were signed out.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not change password");
    }
  };

  const disable = async () => {
    setError(""); setNotice("");
    try {
      await api("/api/2fa/disable", {
        method: "POST",
        body: JSON.stringify({ password: disablePassword, code: disableCode.trim() }),
      });
      setDisableOpen(false);
      setDisablePassword(""); setDisableCode("");
      setNotice("Two-factor sign-in is off. Backup codes were removed.");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not turn two-factor off");
    }
  };

  return (
    <>
      <PageHead title="Security"
        description="Your password and two-factor sign-in for this account." />
      <LoadError error={error} onRetry={load} />
      <Notice text={notice} />
      <section className="card" aria-label="Password" style={{ marginBottom: 16, maxWidth: 760 }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Password</h2>
        <p className="muted small">
          Changing your password signs out sessions on other devices.
        </p>
        <Button variant="outline" onClick={() => setPasswordOpen(true)}>Change password</Button>
      </section>
      <section className="card" aria-label="Two-factor sign-in" style={{ maxWidth: 760 }}>
        <h2 style={{ fontSize: 16, marginTop: 0, display: "flex", gap: 8, alignItems: "center" }}>
          <ShieldCheck size={18} /> Two-factor sign-in
        </h2>
        {!status ? <div className="empty">Loading</div> : (
          <>
            <p style={{ marginTop: 0 }}>
              {status.enabled
                ? <><strong>On.</strong> <span className="muted">Sign-in asks for a code from your authenticator app{status.confirmedAt ? ` since ${fmtDate(status.confirmedAt)}` : ""}. {status.backupCodesLeft} backup code{status.backupCodesLeft === 1 ? "" : "s"} left.</span></>
                : <><strong>Not set up.</strong> <span className="muted">Add an authenticator code as a second step when you sign in.</span></>}
            </p>
            {status.required && (
              <p className="small" role="status">
                Two-factor sign-in is required by {status.requiredBy.join(", ")}.
                {status.enabled ? " It cannot be turned off while that requirement stands." : " Set it up to keep using Pulse."}
              </p>
            )}
            {status.enabled ? (
              <Button variant="danger" disabled={status.required}
                title={status.required
                  ? "Required by " + status.requiredBy.join(", ") + ", so it cannot be turned off here"
                  : undefined}
                onClick={() => setDisableOpen(true)}>
                Turn off two-factor sign-in
              </Button>
            ) : (
              <Button variant="primary" onClick={() => setSetupOpen(true)}>
                Set up two-factor sign-in
              </Button>
            )}
          </>
        )}
      </section>

      {passwordOpen && (
        <Dialog title="Change password" onClose={() => setPasswordOpen(false)}>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="sec-current">Current password</label>
            <input id="sec-current" className="input" type="password" autoComplete="current-password"
              value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} />
          </div>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="sec-new">New password</label>
            <input id="sec-new" className="input" type="password" autoComplete="new-password"
              value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
            <p className="muted small">At least 8 characters.</p>
          </div>
          <div className="field" style={{ marginBottom: 14 }}>
            <label htmlFor="sec-confirm">New password again</label>
            <input id="sec-confirm" className="input" type="password" autoComplete="new-password"
              value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
          </div>
          {error && <p className="error-text" role="alert">{error}</p>}
          <Button variant="primary" onClick={changePassword}>Save new password</Button>
        </Dialog>
      )}
      {setupOpen && (
        <Dialog title="Set up two-factor sign-in" onClose={() => { setSetupOpen(false); load(); }} width={560}>
          <TwoFactorSetupFlow
            onDone={() => { setSetupOpen(false); setNotice("Two-factor sign-in is on."); load(); }}
            onCancel={() => { setSetupOpen(false); load(); }} />
        </Dialog>
      )}
      {disableOpen && (
        <Dialog title="Turn off two-factor sign-in"
          description="Enter your password and a current code, or a backup code. Backup codes stop working."
          onClose={() => setDisableOpen(false)}>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="disable-password">Password</label>
            <input id="disable-password" className="input" type="password" autoComplete="current-password"
              value={disablePassword} onChange={(event) => setDisablePassword(event.target.value)} />
          </div>
          <div className="field" style={{ marginBottom: 14 }}>
            <label htmlFor="disable-code">Code</label>
            <input id="disable-code" className="input" autoComplete="one-time-code"
              value={disableCode} onChange={(event) => setDisableCode(event.target.value)} />
          </div>
          {error && <p className="error-text" role="alert">{error}</p>}
          <Button variant="danger" onClick={disable}>Turn off</Button>
        </Dialog>
      )}
    </>
  );
}

type ApiKeyRow = {
  id: string; name: string; scope: "read" | "write"; maskedKey: string;
  lastUsedAt: string | null; createdAt: string;
};

const API_KEY_SCOPE_OPTIONS = [
  { value: "read", label: "Read-only" },
  { value: "write", label: "Read and write" },
];

export function ApiKeysView() {
  const [keys, setKeys] = useState<ApiKeyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [scope, setScope] = useState("read");
  const [plainKey, setPlainKey] = useState("");
  const [revoking, setRevoking] = useState<ApiKeyRow | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      setKeys(await api<ApiKeyRow[]>("/api/me/api-keys"));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load API keys");
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const create = async () => {
    setError("");
    try {
      const result = await api<ApiKeyRow & { key: string }>("/api/me/api-keys", {
        method: "POST", body: JSON.stringify({ name: name.trim(), scope }),
      });
      setPlainKey(result.key);
      setName("");
      setScope("read");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the key");
    }
  };

  return (
    <>
      <PageHead title="API keys"
        description="Keys for scripts. A read-only key can read analytics but cannot change anything or open operator surfaces. A read and write key acts with your data rights. Neither can change passwords, manage keys, or open admin areas."
        actions={(
          <Button variant="primary" onClick={() => { setPlainKey(""); setCreateOpen(true); }}>
            <Plus size={16} /> Create key
          </Button>
        )} />
      <LoadError error={error} onRetry={load} />
      <Notice text={notice} />
      <section className="card" aria-label="API keys">
        {loading ? <div className="empty">Loading keys</div>
          : keys.length === 0 ? (
            <div className="empty">
              <KeyRound size={22} style={{ marginBottom: 8 }} />
              <div>No API keys yet. Create one for a reporting script or a dashboard tool.</div>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr><th>Name</th><th>Key</th><th>Scope</th><th>Created</th><th>Last used</th><th /></tr>
                </thead>
                <tbody>
                  {keys.map((key) => (
                    <tr key={key.id}>
                      <td><strong>{key.name}</strong></td>
                      <td><code>{key.maskedKey}</code></td>
                      <td>
                        <CustomSelect label={`Scope for ${key.name}`} value={key.scope}
                          options={API_KEY_SCOPE_OPTIONS} minWidth={150}
                          onChange={async (next) => {
                            try {
                              await api(`/api/me/api-keys/${key.id}`, {
                                method: "PATCH", body: JSON.stringify({ scope: next }),
                              });
                              setNotice(`Key "${key.name}" is now ${next === "read" ? "read-only" : "read and write"}.`);
                              setError("");
                              load();
                            } catch (err) {
                              setError(err instanceof Error ? err.message : "Could not change the scope");
                            }
                          }} />
                      </td>
                      <td>{fmtDate(key.createdAt)}</td>
                      <td>{key.lastUsedAt ? fmtDate(key.lastUsedAt) : "Never"}</td>
                      <td>
                        <Button variant="quiet" size="sm" onClick={() => setRevoking(key)}>
                          <Trash2 size={14} /> Revoke
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        <p className="muted small">
          Send a key as a bearer token: <code>Authorization: Bearer pulse_...</code>.
          Only a hash of each key is stored, so a lost key cannot be shown again.
        </p>
      </section>

      {createOpen && (
        <Dialog title={plainKey ? "Copy your new key" : "Create API key"}
          onClose={() => { setCreateOpen(false); setPlainKey(""); }}>
          {plainKey ? (
            <>
              <p className="muted small" style={{ marginTop: 0 }}>
                This is the only time the full key is shown. Store it where
                your script keeps its secrets.
              </p>
              <div className="field" style={{ marginBottom: 14 }}>
                <label htmlFor="plain-key">API key</label>
                <div style={{ display: "flex", gap: 8 }}>
                  <input id="plain-key" className="input" readOnly value={plainKey}
                    style={{ fontFamily: "ui-monospace, monospace" }} />
                  <Button variant="outline" onClick={async () => {
                    if (await copyText(plainKey)) { setCopied(true); setError(""); }
                    else { setCopied(false); setError(COPY_FAILED); }
                  }}>{copied ? <Check size={15} /> : <Copy size={15} />} {copied ? "Copied" : "Copy"}</Button>
                </div>
              </div>
              {error && <p className="error-text" role="alert">{error}</p>}
              <Button variant="primary" onClick={() => { setCreateOpen(false); setPlainKey(""); setCopied(false); }}>
                Done
              </Button>
            </>
          ) : (
            <>
              <div className="field" style={{ marginBottom: 14 }}>
                <label htmlFor="key-name">Name</label>
                <input id="key-name" className="input" value={name}
                  placeholder="Reporting script"
                  onChange={(event) => setName(event.target.value)} />
                <p className="muted small">A name you will recognise when you review keys later.</p>
              </div>
              <div className="field" style={{ marginBottom: 14 }}>
                <span className="field-label">Scope</span>
                <CustomSelect label="API key scope" value={scope}
                  options={API_KEY_SCOPE_OPTIONS} onChange={setScope} />
                <p className="muted small">
                  {scope === "read"
                    ? "Reads analytics and answers Ask Pulse. It cannot change data, export files, or open privacy, import, webhook and share surfaces."
                    : "Reads and changes data with your rights. It still cannot manage keys, change passwords, or open admin areas."}
                </p>
              </div>
              {error && <p className="error-text" role="alert">{error}</p>}
              <Button variant="primary" disabled={!name.trim()} onClick={create}>Create key</Button>
            </>
          )}
        </Dialog>
      )}
      {revoking && (
        <Dialog title="Revoke this key?"
          description={`Scripts using "${revoking.name}" stop working at once. This cannot be undone.`}
          onClose={() => setRevoking(null)}>
          <div style={{ display: "flex", gap: 8 }}>
            <Button variant="danger" onClick={async () => {
              try {
                await api(`/api/me/api-keys/${revoking.id}`, { method: "DELETE" });
                setNotice(`Key "${revoking.name}" revoked.`);
                setRevoking(null);
                load();
              } catch (err) {
                setError(err instanceof Error ? err.message : "Could not revoke the key");
              }
            }}>Revoke key</Button>
            <Button variant="quiet" onClick={() => setRevoking(null)}>Keep key</Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

export function SettingsWebsitesView() {
  const [sites, setSites] = useState<Website[]>([]);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    api<Website[]>("/api/websites").then(setSites)
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load websites"));
  }, []);
  const rows = sites.filter((site) =>
    `${site.name} ${site.domain || ""}`.toLowerCase().includes(search.toLowerCase()));
  return (
    <>
      <PageHead title="Websites"
        description="Websites you can access. Open one to change its details, tracking code, recording and sharing." />
      <LoadError error={error} onRetry={() => window.location.reload()} />
      <div className="toolbar">
        <div className="field grow">
          <label htmlFor="settings-site-search">Search websites</label>
          <input id="settings-site-search" className="input" value={search}
            placeholder="Name or domain"
            onChange={(event) => setSearch(event.target.value)} />
        </div>
      </div>
      <section className="card" aria-label="Websites">
        {rows.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Website</th><th>Domain</th><th>Added</th><th /></tr></thead>
              <tbody>
                {rows.map((site) => (
                  <tr key={site.id}>
                    <td><strong>{site.name}</strong></td>
                    <td>{site.domain || "Not set"}</td>
                    <td>{fmtDate(site.createdAt)}</td>
                    <td>
                      <Link className="btn outline sm" href={`/settings/websites/${site.id}`}>
                        Settings
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="empty">No websites match.</div>}
      </section>
    </>
  );
}

type WebsiteDetail = Website & {
  userId: string | null; teamId: string | null; recorderEnabled: boolean;
  replayConfig: { replay?: boolean; heatmaps?: boolean; sampleRate?: number; masking?: string } | null;
};

export function WebsiteSettingsView({ websiteId, adminContext = false }: {
  websiteId: string; adminContext?: boolean;
}) {
  const router = useRouter();
  const [site, setSite] = useState<WebsiteDetail | null>(null);
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [teams, setTeams] = useState<{ id: string; name: string }[]>([]);
  const [transferTo, setTransferTo] = useState("me");
  const [transferUsername, setTransferUsername] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState("");
  const [confirmKind, setConfirmKind] = useState<"" | "reset" | "delete">("");
  const [confirmText, setConfirmText] = useState("");

  const load = useCallback(async () => {
    try {
      const [detail, teamList] = await Promise.all([
        api<WebsiteDetail>(`/api/websites/${websiteId}`),
        api<{ id: string; name: string }[]>("/api/teams"),
      ]);
      setSite(detail); setName(detail.name); setDomain(detail.domain || "");
      setTeams(teamList);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load this website");
    }
  }, [websiteId]);
  useEffect(() => { load(); }, [load]);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const snippet = `<script defer src="${origin}/script.js" data-website-id="${websiteId}"></script>`;
  const recorderSnippet = `<script defer src="${origin}/recorder.js" data-website-id="${websiteId}"></script>`;

  const act = async (fn: () => Promise<unknown>, message: string) => {
    setError(""); setNotice("");
    try {
      await fn();
      setNotice(message);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That did not work");
    }
  };

  if (!site) {
    return (
      <>
        <PageHead title="Website settings" description="Details, tracking code, recording and sharing for this website." />
        <LoadError error={error} onRetry={load} />
        {!error && <div className="card empty">Loading website</div>}
      </>
    );
  }

  const recorder = {
    enabled: site.recorderEnabled,
    replay: site.replayConfig?.replay !== false,
    heatmaps: site.replayConfig?.heatmaps !== false,
    sampleRate: site.replayConfig?.sampleRate ?? 0.15,
    masking: site.replayConfig?.masking || "moderate",
  };
  const saveRecorder = (next: typeof recorder) => act(
    () => api(`/api/websites/${websiteId}`, {
      method: "POST",
      body: JSON.stringify({
        recorderEnabled: next.enabled,
        replayConfig: {
          replay: next.replay, heatmaps: next.heatmaps,
          sampleRate: next.sampleRate, masking: next.masking,
        },
      }),
    }),
    "Recording settings saved.",
  );

  const copy = async (value: string, label: string) => {
    if (await copyText(value)) { setCopied(label); setError(""); }
    else { setCopied(""); setError(COPY_FAILED); }
  };

  return (
    <>
      <PageHead title={site.name}
        description={`${adminContext ? "Admin view of website settings. " : ""}Details, tracking code, recording, sharing and ownership for this website.`}
        actions={(
          <Link className="btn outline" href={`/websites/${websiteId}`}>Open overview</Link>
        )} />
      <LoadError error={error} onRetry={load} />
      <Notice text={notice} />

      <section className="card" aria-label="Details" style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Details</h2>
        <div className="grid-2" style={{ marginBottom: 12 }}>
          <div className="field">
            <label htmlFor="site-name">Name</label>
            <input id="site-name" className="input" value={name}
              onChange={(event) => setName(event.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="site-domain">Domain</label>
            <input id="site-domain" className="input" value={domain}
              placeholder="example.com"
              onChange={(event) => setDomain(event.target.value)} />
          </div>
        </div>
        <div className="field" style={{ marginBottom: 14 }}>
          <label htmlFor="site-id">Website ID</label>
          <div style={{ display: "flex", gap: 8 }}>
            <input id="site-id" className="input" readOnly value={site.id}
              style={{ fontFamily: "ui-monospace, monospace" }} />
            <Button variant="outline" onClick={() => copy(site.id, "id")}>
              {copied === "id" ? <Check size={15} /> : <Copy size={15} />} Copy
            </Button>
          </div>
        </div>
        <Button variant="primary" disabled={!name.trim()} onClick={() => {
          const cleanDomain = domain.trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
          if (cleanDomain && !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(cleanDomain)) {
            setError("That domain does not look right. Use a host name like example.com.");
            return;
          }
          act(() => api(`/api/websites/${websiteId}`, {
            method: "POST",
            body: JSON.stringify({ name: name.trim(), domain: cleanDomain || null }),
          }), "Website details saved.");
        }}>Save details</Button>
      </section>

      <section className="card" aria-label="Tracking code" style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Tracking code</h2>
        <p className="muted small">Add this to the head of every page on the site.</p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input aria-label="Tracking snippet" className="input" readOnly value={snippet}
            style={{ flex: 1, minWidth: 260, fontFamily: "ui-monospace, monospace", fontSize: 12 }} />
          <Button variant="outline" onClick={() => copy(snippet, "snippet")}>
            {copied === "snippet" ? <Check size={15} /> : <Copy size={15} />} Copy snippet
          </Button>
          <Link className="btn outline" href={`/console/${websiteId}`}>Test collection</Link>
        </div>
      </section>

      <section className="card" aria-label="Recording" style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Replay and heatmap recording</h2>
        <p className="muted small">
          Field values are never recorded. Mark anything sensitive with
          data-pulse-mask, or use strict masking to hide all recorded text.
        </p>
        <div style={{ display: "flex", gap: 20, flexWrap: "wrap", alignItems: "flex-end", marginBottom: 12 }}>
          <Toggle label="Recording on" checked={recorder.enabled}
            onChange={(value) => saveRecorder({ ...recorder, enabled: value })} />
          <Toggle label="Session replay" checked={recorder.replay}
            onChange={(value) => saveRecorder({ ...recorder, replay: value })} />
          <Toggle label="Heatmaps" checked={recorder.heatmaps}
            onChange={(value) => saveRecorder({ ...recorder, heatmaps: value })} />
          <div className="field">
            <span className="field-label">Visitors recorded</span>
            <CustomSelect label="Sample rate" value={String(recorder.sampleRate)}
              options={[
                { value: "0.05", label: "1 in 20" }, { value: "0.15", label: "About 1 in 7" },
                { value: "0.25", label: "1 in 4" }, { value: "0.5", label: "1 in 2" },
                { value: "1", label: "Everyone" },
              ]}
              onChange={(value) => saveRecorder({ ...recorder, sampleRate: Number(value) })} />
          </div>
          <div className="field">
            <span className="field-label">Text masking</span>
            <CustomSelect label="Text masking" value={recorder.masking}
              options={[
                { value: "moderate", label: "Mask marked and sensitive text" },
                { value: "strict", label: "Mask all text" },
              ]}
              onChange={(value) => saveRecorder({ ...recorder, masking: value })} />
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input aria-label="Recorder snippet" className="input" readOnly value={recorderSnippet}
            style={{ flex: 1, minWidth: 260, fontFamily: "ui-monospace, monospace", fontSize: 12 }} />
          <Button variant="outline" onClick={() => copy(recorderSnippet, "recorder")}>
            {copied === "recorder" ? <Check size={15} /> : <Copy size={15} />} Copy recorder snippet
          </Button>
        </div>
      </section>

      <section className="card" aria-label="Share links" style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Share links</h2>
        <ShareManager endpoint={`/api/websites/${websiteId}`} entityName={site.name} />
      </section>

      <section className="card" aria-label="Ownership" style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Ownership</h2>
        <p className="muted small">
          This website belongs to {site.teamId ? "a team" : "a person"}.
          Moving it into a team needs a team manager or owner. Moving it out
          of a team needs the same in the current team.
        </p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div className="field">
            <span className="field-label">Transfer to</span>
            <CustomSelect label="Transfer to" value={transferTo} minWidth={220}
              options={[
                { value: "me", label: "Me personally" },
                { value: "user", label: "Another user by username" },
                ...teams.map((team) => ({ value: `team:${team.id}`, label: `Team: ${team.name}` })),
              ]}
              onChange={setTransferTo} />
          </div>
          {transferTo === "user" && (
            <div className="field">
              <label htmlFor="transfer-username">Username</label>
              <input id="transfer-username" className="input" value={transferUsername}
                onChange={(event) => setTransferUsername(event.target.value)} />
            </div>
          )}
          <Button variant="outline"
            disabled={transferTo === "user" && !transferUsername.trim()}
            onClick={() => act(
              () => api(`/api/websites/${websiteId}/transfer`, {
                method: "POST",
                body: JSON.stringify(
                  transferTo.startsWith("team:")
                    ? { teamId: transferTo.slice(5) }
                    : transferTo === "user"
                      ? { username: transferUsername.trim() }
                      : {}),
              }),
              "Website transferred.",
            )}>Transfer website</Button>
        </div>
      </section>

      <section className="card" aria-label="Danger zone">
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Danger zone</h2>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Button variant="danger" onClick={() => { setConfirmKind("reset"); setConfirmText(""); }}>
            Reset statistics
          </Button>
          <Button variant="danger" onClick={() => { setConfirmKind("delete"); setConfirmText(""); }}>
            Delete website
          </Button>
        </div>
        <p className="muted small">
          Reset marks a fresh start for reporting. Delete removes the website
          from Pulse for everyone who could see it.
        </p>
      </section>

      {confirmKind && (
        <Dialog
          title={confirmKind === "reset" ? "Reset statistics?" : "Delete this website?"}
          description={confirmKind === "reset"
            ? `Type the website name, ${site.name}, to confirm the reset.`
            : `Type the website name, ${site.name}, to confirm deletion.`}
          onClose={() => setConfirmKind("")}>
          <div className="field" style={{ marginBottom: 14 }}>
            <label htmlFor="confirm-name">Website name</label>
            <input id="confirm-name" className="input" value={confirmText}
              onChange={(event) => setConfirmText(event.target.value)} />
          </div>
          {error && <p className="error-text" role="alert">{error}</p>}
          <div style={{ display: "flex", gap: 8 }}>
            <Button variant="danger" disabled={confirmText !== site.name} onClick={async () => {
              if (confirmKind === "reset") {
                await act(() => api(`/api/websites/${websiteId}/reset`, {
                  method: "POST", body: JSON.stringify({}),
                }), "Statistics reset. Reports start fresh from now.");
                setConfirmKind("");
              } else {
                try {
                  await api(`/api/websites/${websiteId}`, { method: "DELETE" });
                  router.push(adminContext ? "/admin/websites" : "/settings/websites");
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Could not delete the website");
                }
              }
            }}>{confirmKind === "reset" ? "Reset statistics" : "Delete website"}</Button>
            <Button variant="quiet" onClick={() => setConfirmKind("")}>Cancel</Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
