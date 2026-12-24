"use client";
import { translate as pulseT } from "../i18n";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";

// Admin single sign-on settings for OIDC and SAML. Environment values
// win over stored ones. Secrets are write-only: the form never
// receives a stored secret back.

type PublicConfig = {
  oidc: {
    configured: boolean; issuer?: string; clientId?: string; label?: string;
    allowedDomain?: string | null; hasClientSecret?: boolean; source?: string;
  };
  saml: {
    configured: boolean; idpEntityId?: string; idpSsoUrl?: string;
    spEntityId?: string | null; label?: string; hasCertificate?: boolean;
    source?: string; assertionVerification?: string;
  };
  stored: {
    oidc: {
      issuer: string; clientId: string; label: string;
      allowedDomain: string | null; hasClientSecret: boolean;
    } | null;
    saml: {
      idpEntityId: string; idpSsoUrl: string; idpCertificate: string;
      spEntityId: string | null; label: string;
    } | null;
  };
};

export function SsoSettings() {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [oidc, setOidc] = useState({
    issuer: "", clientId: "", clientSecret: "", label: "", allowedDomain: "",
  });
  const [saml, setSaml] = useState({
    idpEntityId: "", idpSsoUrl: "", idpCertificate: "", spEntityId: "", label: "",
  });

  const load = useCallback(async () => {
    try {
      const next = await api<PublicConfig>("/api/pulse/settings/sso");
      setConfig(next);
      setError("");
      if (next.stored.oidc) {
        setOidc({
          issuer: next.stored.oidc.issuer,
          clientId: next.stored.oidc.clientId,
          clientSecret: "",
          label: next.stored.oidc.label,
          allowedDomain: next.stored.oidc.allowedDomain || "",
        });
      }
      if (next.stored.saml) {
        setSaml({
          idpEntityId: next.stored.saml.idpEntityId,
          idpSsoUrl: next.stored.saml.idpSsoUrl,
          idpCertificate: next.stored.saml.idpCertificate,
          spEntityId: next.stored.saml.spEntityId || "",
          label: next.stored.saml.label,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load SSO settings"));
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const save = async (section: "oidc" | "saml") => {
    setBusy(section); setError(""); setNotice("");
    try {
      const body = section === "oidc"
        ? {
          oidc: {
            issuer: oidc.issuer, clientId: oidc.clientId,
            clientSecret: oidc.clientSecret || undefined,
            label: oidc.label || undefined,
            allowedDomain: oidc.allowedDomain || null,
          },
        }
        : {
          saml: {
            idpEntityId: saml.idpEntityId, idpSsoUrl: saml.idpSsoUrl,
            idpCertificate: saml.idpCertificate,
            spEntityId: saml.spEntityId || null,
            label: saml.label || undefined,
          },
        };
      setConfig(await api<PublicConfig>("/api/pulse/settings/sso", {
        method: "PUT", body: JSON.stringify(body),
      }));
      setNotice(section === "oidc"
        ? pulseT("OIDC settings saved. The sign-in button appears on the login screen.")
        : pulseT("SAML settings saved. The metadata address below is ready to give your identity provider."));
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not save SSO settings"));
    } finally { setBusy(""); }
  };

  const clear = async (section: "oidc" | "saml") => {
    setBusy(section); setError(""); setNotice("");
    try {
      setConfig(await api<PublicConfig>("/api/pulse/settings/sso", {
        method: "PUT", body: JSON.stringify({ [section]: null }),
      }));
      setNotice(pulseT("Stored settings removed. Environment variables, if set, still apply."));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not remove SSO settings"));
    } finally { setBusy(""); }
  };

  const field = (
    label: string, value: string, onChange: (value: string) => void,
    extra: React.InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <div className="field" style={{ marginBottom: 12 }}>
      <label htmlFor={`sso-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}>{label}</label>
      <input id={`sso-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
        className="input" value={value}
        onChange={(event) => onChange(event.target.value)} {...extra} />
    </div>
  );

  const origin = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <>
      <div className="page-header">
        <div>
          <h1> {pulseT("Single sign-on")} </h1>
          <p>
             {pulseT("Sign-in through your identity provider. A verified email must match an existing Pulse username; sign-in never creates accounts.")}
</p>
        </div>
      </div>
      {error && <p className="error-text" role="alert">{error}</p>}
      {notice && <p className="small" role="status">{notice}</p>}
      {!config && !error && <div className="card empty"> {pulseT("Loading SSO settings")} </div>}
      {config && (
        <div className="grid-2">
          <section className="card" aria-label={pulseT("OIDC settings")}>
            <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("OIDC")} </h2>
            <p className="muted small">
              {config.oidc.configured
                ? pulseT("Active from {0}: {1}", [config.oidc.source === "env" ? "environment variables" : "these settings", config.oidc.issuer])
                : pulseT("Not configured. Save an issuer and client below, or set OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET.")}
            </p>
            <p className="muted small">
               {pulseT("Register this redirect address at the provider:")} {" "}
              <code>{origin}/api/auth/oidc/callback</code>
            </p>
            {field("Issuer URL", oidc.issuer,
              (v) => setOidc({ ...oidc, issuer: v }),
              { placeholder: "https://idp.example.com", autoComplete: "off" })}
            {field("Client ID", oidc.clientId,
              (v) => setOidc({ ...oidc, clientId: v }), { autoComplete: "off" })}
            {field("Client secret", oidc.clientSecret,
              (v) => setOidc({ ...oidc, clientSecret: v }),
              {
                type: "password", autoComplete: "new-password",
                placeholder: config.stored.oidc?.hasClientSecret
                  ? "Saved, leave blank to keep it" : "Client secret",
              })}
            {field("Button label", oidc.label,
              (v) => setOidc({ ...oidc, label: v }),
              { placeholder: pulseT("Single sign-on") })}
            {field("Allowed email domain (optional)", oidc.allowedDomain,
              (v) => setOidc({ ...oidc, allowedDomain: v }),
              { placeholder: pulseT("example.com") })}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" className="btn primary"
                disabled={busy !== "" || !oidc.issuer || !oidc.clientId}
                onClick={() => save("oidc")}>
                {busy === "oidc" ? pulseT("Saving") : pulseT("Save OIDC")}
              </button>
              {config.stored.oidc && (
                <button type="button" className="btn quiet"
                  disabled={busy !== ""} onClick={() => clear("oidc")}>
                   {pulseT("Remove stored OIDC")}
</button>
              )}
            </div>
          </section>

          <section className="card" aria-label={pulseT("SAML settings")}>
            <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("SAML")} </h2>
            <p className="muted small">
              {config.saml.configured
                ? pulseT("Configured from {0}.", [config.saml.source === "env" ? "environment variables" : "these settings"])
                : pulseT("Not configured. Save the identity provider details below, or set the SAML environment variables.")}
            </p>
            <p className="muted small">
               {pulseT("Assertions must be signed with the certificate below. Sign-in starts at /api/auth/saml/login and the email NameID must match an existing Pulse account.")}
</p>
            <p className="muted small">
               {pulseT("Service provider metadata:")} {" "}
              <code>{origin}/api/auth/saml/metadata</code>
              <br />
               {pulseT("Assertion consumer address:")} <code>{origin}/api/auth/saml/acs</code>
            </p>
            {field("Identity provider entity ID", saml.idpEntityId,
              (v) => setSaml({ ...saml, idpEntityId: v }), { autoComplete: "off" })}
            {field("Identity provider sign-on URL", saml.idpSsoUrl,
              (v) => setSaml({ ...saml, idpSsoUrl: v }),
              { placeholder: "https://idp.example.com/sso/saml", autoComplete: "off" })}
            <div className="field" style={{ marginBottom: 12 }}>
              <label htmlFor="sso-idp-certificate"> {pulseT("Identity provider signing certificate")} </label>
              <textarea id="sso-idp-certificate" className="input" rows={5} value={saml.idpCertificate}
                onChange={(event) => setSaml({ ...saml, idpCertificate: event.target.value })}
                placeholder={pulseT("-----BEGIN CERTIFICATE-----")} />
            </div>
            {field("Service provider entity ID (optional)", saml.spEntityId,
              (v) => setSaml({ ...saml, spEntityId: v }),
              { placeholder: pulseT("{0}/api/auth/saml/metadata", [origin]) })}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" className="btn primary"
                disabled={busy !== "" || !saml.idpEntityId || !saml.idpSsoUrl}
                onClick={() => save("saml")}>
                {busy === "saml" ? pulseT("Saving") : pulseT("Save SAML")}
              </button>
              {config.stored.saml && (
                <button type="button" className="btn quiet"
                  disabled={busy !== ""} onClick={() => clear("saml")}>
                   {pulseT("Remove stored SAML")}
</button>
              )}
            </div>
          </section>
        </div>
      )}
    </>
  );
}
