import { createHash, createHmac, createSign } from "crypto";
import { badRequest } from "./errors";
import { assertPublicUrl } from "./netguard";

// Real warehouse delivery for export jobs. S3 (and S3-compatible storage)
// gets a signed PUT of the export file. BigQuery gets a load job through
// the upload API with a service account. Credentials live on the job
// config, are masked on read, and are never echoed in errors or logs.
// Outbound addresses pass the same private-network guard as webhooks, and
// redirects are refused rather than followed.

export type ExportConfig = Record<string, unknown>;

function text(config: ExportConfig, key: string) {
  const value = config[key];
  return typeof value === "string" ? value.trim() : "";
}

export function exportConfigProblem(destination: string, config: ExportConfig) {
  if (destination === "s3") {
    if (!text(config, "bucket")) return "Add the bucket name";
    if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(text(config, "bucket"))) {
      return "That bucket name does not look right";
    }
    if (!text(config, "accessKeyId")) return "Add the access key id";
    if (!text(config, "secretAccessKey") && !text(config, "secretKey")) {
      return "Add the secret access key";
    }
    const endpoint = text(config, "endpoint");
    if (endpoint) {
      let url: URL;
      try { url = new URL(endpoint); } catch { return "That endpoint address does not look right"; }
      if (url.username || url.password) return "Endpoint addresses with embedded credentials are not accepted";
      if (url.protocol !== "https:" && process.env.PULSE_ALLOW_LOCAL_SINKS !== "true") {
        return "The endpoint must use https";
      }
    }
    const region = text(config, "region");
    if (region && !/^[a-z0-9-]{3,30}$/.test(region)) return "That region does not look right";
  }
  if (destination === "bigquery") {
    const parsed = bigQueryTarget(config);
    if (!parsed.projectId) return "Add the Google Cloud project id";
    if (!parsed.dataset) return "Add the dataset name";
    if (!parsed.table) return "Add the table name";
    if (!/^[A-Za-z0-9_-]+$/.test(parsed.dataset) || !/^[A-Za-z0-9_-]+$/.test(parsed.table)) {
      return "Dataset and table names use letters, numbers, dashes and underscores";
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(text(config, "serviceAccountEmail"))) {
      return "Add the service account email";
    }
    if (!text(config, "privateKey").includes("PRIVATE KEY")) {
      return "Add the service account private key, including the BEGIN and END lines";
    }
  }
  return null;
}

export function assertExportConfig(destination: string, config: ExportConfig) {
  const problem = exportConfigProblem(destination, config);
  if (problem) throw badRequest(problem);
}

function bigQueryTarget(config: ExportConfig) {
  let projectId = text(config, "projectId");
  let dataset = text(config, "dataset");
  // Older jobs stored dataset as project.dataset in one field.
  if (!projectId && dataset.includes(".")) {
    const [project, rest] = dataset.split(".", 2);
    projectId = project;
    dataset = rest;
  }
  return { projectId, dataset, table: text(config, "table") || "pulse_events" };
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 60000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, redirect: "manual", signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function sha256Hex(value: string | Buffer) {
  return createHash("sha256").update(value).digest("hex");
}

function hmac(key: Buffer | string, value: string) {
  return createHmac("sha256", key).update(value).digest();
}

// Signed PUT to S3 or compatible storage. Path style when a custom
// endpoint is set (MinIO and friends), virtual-host style for AWS.
export async function uploadToS3(
  config: ExportConfig, key: string, body: string, contentType: string,
) {
  const bucket = text(config, "bucket");
  const region = text(config, "region") || "us-east-1";
  const accessKeyId = text(config, "accessKeyId");
  const secretAccessKey = text(config, "secretAccessKey") || text(config, "secretKey");
  const sessionToken = text(config, "sessionToken");
  const endpoint = text(config, "endpoint");
  const encodedKey = key.split("/").map(encodeURIComponent).join("/");
  const url = endpoint
    ? `${endpoint.replace(/\/+$/, "")}/${bucket}/${encodedKey}`
    : `https://${bucket}.s3.${region}.amazonaws.com/${encodedKey}`;
  const checked = await assertPublicUrl(url);
  if (checked.protocol !== "https:" && process.env.PULSE_ALLOW_LOCAL_SINKS !== "true") {
    throw new Error("The storage endpoint must use https");
  }
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(body);
  const headers: Record<string, string> = {
    "content-type": contentType,
    host: checked.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };
  if (sessionToken) headers["x-amz-security-token"] = sessionToken;
  const signedHeaders = Object.keys(headers).sort().join(";");
  const canonicalHeaders = Object.keys(headers).sort()
    .map((name) => `${name}:${headers[name].trim()}\n`).join("");
  const canonicalRequest = [
    "PUT", checked.pathname, "", canonicalHeaders, signedHeaders, payloadHash,
  ].join("\n");
  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(canonicalRequest),
  ].join("\n");
  const signingKey = hmac(
    hmac(hmac(hmac(`AWS4${secretAccessKey}`, dateStamp), region), "s3"),
    "aws4_request",
  );
  const signature = createHmac("sha256", signingKey).update(stringToSign).digest("hex");
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, `
    + `SignedHeaders=${signedHeaders}, Signature=${signature}`;
  const res = await fetchWithTimeout(checked.toString(), {
    method: "PUT", headers, body,
  });
  const responseText = await res.text().catch(() => "");
  if (res.status < 200 || res.status >= 300) {
    const code = responseText.match(/<Code>([^<]+)<\/Code>/)?.[1];
    throw new Error(`Storage refused the upload (HTTP ${res.status}${code ? `, ${code}` : ""})`);
  }
  return { location: `s3://${bucket}/${key}` };
}

function base64Url(value: string | Buffer) {
  return Buffer.from(value).toString("base64url");
}

async function bigQueryAccessToken(config: ExportConfig) {
  const email = text(config, "serviceAccountEmail");
  const privateKey = text(config, "privateKey").replace(/\\n/g, "\n");
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64Url(JSON.stringify({
    iss: email,
    scope: "https://www.googleapis.com/auth/bigquery",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  }));
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  let signature: string;
  try {
    signature = signer.sign(privateKey, "base64url");
  } catch {
    throw new Error("The service account private key could not be read");
  }
  const assertion = `${header}.${claims}.${signature}`;
  // Server environment only, for pointing tests at a local sink. Job
  // config can never set these, so a job cannot redirect the credential.
  const tokenUrl = process.env.PULSE_BIGQUERY_TOKEN_URL
    || "https://oauth2.googleapis.com/token";
  const checked = await assertPublicUrl(tokenUrl);
  const res = await fetchWithTimeout(checked.toString(), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }).toString(),
  }, 30000);
  const data = await res.json().catch(() => ({})) as { access_token?: string };
  if (!res.ok || !data.access_token) {
    throw new Error(`Google refused the service account sign-in (HTTP ${res.status})`);
  }
  return data.access_token;
}

export const BIGQUERY_SCHEMA = [
  { name: "created_at", type: "TIMESTAMP" },
  { name: "event_type", type: "STRING" },
  { name: "event_name", type: "STRING" },
  { name: "url_path", type: "STRING" },
  { name: "page_title", type: "STRING" },
  { name: "referrer_domain", type: "STRING" },
  { name: "utm_source", type: "STRING" },
  { name: "utm_medium", type: "STRING" },
  { name: "utm_campaign", type: "STRING" },
  { name: "browser", type: "STRING" },
  { name: "os", type: "STRING" },
  { name: "device", type: "STRING" },
  { name: "country", type: "STRING" },
  { name: "distinct_id", type: "STRING" },
  { name: "session_id", type: "STRING" },
  { name: "visit_id", type: "STRING" },
  { name: "revenue_amount", type: "FLOAT64" },
  { name: "revenue_currency", type: "STRING" },
];

// Load job through the BigQuery upload API. Rows append to the table; the
// table is created with the export schema when it does not exist yet.
export async function loadToBigQuery(
  config: ExportConfig, body: string, format: string,
) {
  const { projectId, dataset, table } = bigQueryTarget(config);
  const location = text(config, "location");
  const token = await bigQueryAccessToken(config);
  const uploadBase = (process.env.PULSE_BIGQUERY_UPLOAD_BASE
    || "https://bigquery.googleapis.com").replace(/\/+$/, "");
  const apiBase = (process.env.PULSE_BIGQUERY_API_BASE
    || "https://bigquery.googleapis.com").replace(/\/+$/, "");
  const job = {
    configuration: {
      load: {
        destinationTable: { projectId, datasetId: dataset, tableId: table },
        sourceFormat: format === "csv" ? "CSV" : "NEWLINE_DELIMITED_JSON",
        ...(format === "csv" ? { skipLeadingRows: 1 } : {}),
        writeDisposition: "WRITE_APPEND",
        createDisposition: "CREATE_IF_NEEDED",
        schema: { fields: BIGQUERY_SCHEMA },
      },
    },
    ...(location ? { jobReference: { projectId, location } } : {}),
  };
  const boundary = `pulse-${createHash("sha256").update(body).digest("hex").slice(0, 24)}`;
  const multipart = [
    `--${boundary}`,
    "Content-Type: application/json; charset=UTF-8",
    "",
    JSON.stringify(job),
    `--${boundary}`,
    `Content-Type: ${format === "csv" ? "text/csv" : "application/octet-stream"}`,
    "",
    body,
    `--${boundary}--`,
    "",
  ].join("\r\n");
  const uploadUrl = `${uploadBase}/upload/bigquery/v2/projects/`
    + `${encodeURIComponent(projectId)}/jobs?uploadType=multipart`;
  const checked = await assertPublicUrl(uploadUrl);
  const res = await fetchWithTimeout(checked.toString(), {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": `multipart/related; boundary=${boundary}`,
    },
    body: multipart,
  }, 120000);
  const created = await res.json().catch(() => ({})) as {
    jobReference?: { jobId?: string; location?: string };
    status?: { state?: string; errorResult?: { message?: string } };
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(`BigQuery refused the load job (HTTP ${res.status})`);
  }
  const jobId = created.jobReference?.jobId;
  let state = created.status?.state;
  let errorMessage = created.status?.errorResult?.message;
  // Poll until the load finishes, bounded so a stuck job fails plainly
  // instead of holding the request open.
  for (let attempt = 0; jobId && state !== "DONE" && attempt < 25; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const jobLocation = created.jobReference?.location || location;
    const pollUrl = `${apiBase}/bigquery/v2/projects/${encodeURIComponent(projectId)}`
      + `/jobs/${encodeURIComponent(jobId)}`
      + (jobLocation ? `?location=${encodeURIComponent(jobLocation)}` : "");
    const pollChecked = await assertPublicUrl(pollUrl);
    const poll = await fetchWithTimeout(pollChecked.toString(), {
      headers: { authorization: `Bearer ${token}` },
    }, 30000);
    const data = await poll.json().catch(() => ({})) as typeof created;
    if (!poll.ok) throw new Error(`BigQuery job check failed (HTTP ${poll.status})`);
    state = data.status?.state;
    errorMessage = data.status?.errorResult?.message;
  }
  if (state !== "DONE") throw new Error("BigQuery load job did not finish in time");
  if (errorMessage) {
    throw new Error(`BigQuery load failed: ${errorMessage.slice(0, 200)}`);
  }
  return { location: `${projectId}.${dataset}.${table}` };
}
