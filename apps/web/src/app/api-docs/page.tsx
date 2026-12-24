"use client";
import { translate as pulseT } from "../../i18n";
import { useEffect, useMemo, useState } from "react";

type Op = { method: string; path: string; operationId: string; params: string[]; hasBody: boolean };

export default function ApiDocsPage() {
  const [ops, setOps] = useState<Op[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    fetch("/api/openapi").then((r) => r.json()).then((spec) => {
      const list: Op[] = [];
      for (const [path, methods] of Object.entries<any>(spec.paths ?? {})) {
        for (const [method, op] of Object.entries<any>(methods)) {
          list.push({ method, path, operationId: op.operationId, params: (op.parameters ?? []).map((p: any) => p.name), hasBody: Boolean(op.requestBody) });
        }
      }
      setOps(list.sort((a, b) => a.path.localeCompare(b.path)));
    }).catch(() => setError(pulseT("Could not load the API spec.")));
  }, []);
  const shown = useMemo(() => ops.filter((o) => `${o.method} ${o.path} ${o.operationId}`.toLowerCase().includes(query.toLowerCase())), [ops, query]);
  return (
    <main style={{ maxWidth: 960, margin: "0 auto", padding: 24, overflowWrap: "anywhere" }}>
      <h1> {pulseT("Pulse API")} </h1>
      <p> {pulseT("Every REST operation Pulse exposes. The machine readable spec lives at")} <a href="/api/openapi">/api/openapi</a>  {pulseT("and works with Swagger UI or any OpenAPI tool. Use a scoped API key in the x-api-key header.")} </p>
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={pulseT("Search operations")} aria-label={pulseT("Search operations")} style={{ width: "100%", boxSizing: "border-box", padding: 10, margin: "12px 0" }} />
      {error ? <p>{error}</p> : null}
      <p>{shown.length}  {pulseT("operations")} </p>
      {shown.map((o) => (
        <div key={o.operationId} style={{ borderTop: "1px solid #ddd", padding: "10px 0" }}>
          <strong>{o.method.toUpperCase()}</strong> <code style={{ overflowWrap: "anywhere" }}>{o.path}</code>
          <div style={{ overflowWrap: "anywhere" }}>{o.operationId}{o.hasBody ? pulseT(", JSON body") : ""}{o.params.length ? pulseT(", params: {0}", [o.params.join(", ")]) : ""}</div>
        </div>
      ))}
    </main>
  );
}
