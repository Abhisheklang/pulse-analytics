import { createHash } from "crypto";
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { prisma } from "./db";
import { ApiError, badRequest } from "./errors";
import { loadToBigQuery, uploadToS3 } from "./warehouse";

// Shared helpers for replay, heatmaps, errors, export, import and privacy.

export function rangeFromQuery(query: URLSearchParams) {
  const endAt = Number(query.get("endAt")) || Date.now();
  const startAt = Number(query.get("startAt")) || endAt - 30 * 86400000;
  return { start: new Date(Math.min(startAt, endAt)), end: new Date(Math.max(startAt, endAt)) };
}

export async function audit(user: { id: string; username: string }, action: string,
  websiteId: string | null, details: Record<string, unknown> = {}) {
  await prisma.pulseAuditLog.create({
    data: { userId: user.id || null, username: user.username, action, websiteId, details: details as object },
  }).catch((error) => console.error("Audit log write failed", error));
}

// Replay masking. Input values are always removed. In strict mode every text
// run is masked; in moderate mode text flagged as sensitive is masked and
// long digit or email-like runs are masked wherever they appear.
const SENSITIVE_TEXT = /[\w.+-]+@[\w-]+\.[\w.]+|\b(?:\d[ -]?){12,19}\b/g;

export function maskText(value: string, masking: string) {
  if (masking === "strict") return "•".repeat(Math.min(Math.max(value.length, 1), 40));
  return value.replace(SENSITIVE_TEXT, (m) => "•".repeat(Math.min(m.length, 24)));
}

export function maskReplayEvents(events: unknown, masking: string): Record<string, unknown>[] {
  if (!Array.isArray(events)) return [];
  const clean = (node: unknown, key = ""): unknown => {
    if (typeof node === "string") {
      if (["value", "inputValue", "password"].includes(key)) return "";
      if (key === "href" || key === "url") return node.split("?")[0].slice(0, 300);
      // Structural fields keep their values; everything else is treated
      // as recorded text and masked by the same rules, whatever key the
      // recorder put it under.
      if (["type", "kind", "path", "tag", "id", "name"].includes(key)) {
        return node.slice(0, 300);
      }
      return maskText(node.slice(0, 500), masking);
    }
    if (Array.isArray(node)) return node.slice(0, 200).map((item) => clean(item, key));
    if (node && typeof node === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(node as Record<string, unknown>).slice(0, 40)) {
        if (k === "html" || k === "outerHTML" || k === "innerHTML") continue;
        out[k] = clean(v, k);
      }
      if ((node as Record<string, unknown>).masked === true && typeof out.text === "string") {
        out.text = "•".repeat(Math.min(Math.max((out.text as string).length, 1), 40));
      }
      return out;
    }
    if (typeof node === "number" || typeof node === "boolean" || node === null) return node;
    return undefined;
  };
  return events.slice(0, 500)
    .map((event) => clean(event))
    .filter((event): event is Record<string, unknown> =>
      Boolean(event) && typeof event === "object" && typeof (event as Record<string, unknown>).type === "string");
}

export function replayConfigOf(website: { recorderEnabled: boolean; replayConfig: unknown }) {
  const config = (website.replayConfig || {}) as Record<string, unknown>;
  return {
    enabled: website.recorderEnabled,
    replay: config.replay !== false,
    heatmaps: config.heatmaps !== false,
    sampleRate: typeof config.sampleRate === "number" ? Math.min(1, Math.max(0, config.sampleRate)) : 0.15,
    masking: typeof config.masking === "string" ? config.masking : "moderate",
  };
}

// Error grouping: name plus message with volatile parts removed plus the
// first stack frame, hashed. The same failure from many visitors lands on
// one issue even when ids or numbers inside the message differ.
export function errorFingerprint(name: string, message: string, stack: string | null) {
  const normalized = message
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, "<id>")
    .replace(/\d+/g, "<n>")
    .replace(/https?:\/\/\S+/g, "<url>")
    .slice(0, 300);
  const frame = (stack || "").split("\n").map((line) => line.trim())
    .find((line) => line.startsWith("at ")) || "";
  const frameKey = frame.replace(/:\d+:\d+\)?$/, "").slice(0, 200);
  return createHash("sha256").update(`${name}|${normalized}|${frameKey}`).digest("hex").slice(0, 40);
}

const ERROR_QUOTA_PER_MINUTE = 120;

export async function recordError(input: {
  websiteId: string; sessionId: string; visitId: string;
  browser: string; os: string; device: string;
  payload: Record<string, unknown>;
}) {
  const { websiteId, payload } = input;
  const name = String(payload.name || "Error").slice(0, 120);
  const message = String(payload.message || "Unknown error").slice(0, 1000);
  const stack = payload.stack ? String(payload.stack).slice(0, 6000) : null;
  if (!message.trim()) throw badRequest("Error message is required");

  const bucket = new Date().toISOString().slice(0, 16);
  const counter = await prisma.errorRateLimit.upsert({
    where: { websiteId },
    create: { websiteId, bucket, count: 1 },
    update: {},
  });
  let count = counter.count;
  if (counter.bucket !== bucket) {
    await prisma.errorRateLimit.update({ where: { websiteId }, data: { bucket, count: 1 } });
    count = 1;
  } else {
    const updated = await prisma.errorRateLimit.update({
      where: { websiteId }, data: { count: { increment: 1 } },
    });
    count = updated.count;
  }
  if (count > ERROR_QUOTA_PER_MINUTE) {
    const error = new ApiError(429, "rate-limited", "Too many errors from this website right now");
    error.headers = { "retry-after": "60" };
    throw error;
  }

  const now = new Date();
  const fingerprint = errorFingerprint(name, message, stack);
  const issue = await prisma.errorIssue.upsert({
    where: { websiteId_fingerprint: { websiteId, fingerprint } },
    create: {
      websiteId, fingerprint, title: `${name}: ${message}`.slice(0, 300),
      firstSeenAt: now, lastSeenAt: now,
    },
    update: { lastSeenAt: now },
  });
  // A resolved issue that happens again reopens, so it is not missed.
  if (issue.status === "resolved") {
    await prisma.errorIssue.update({
      where: { id: issue.id }, data: { status: "unresolved", resolvedAt: null },
    });
  }
  let urlPath: string | null = null;
  try { urlPath = new URL(String(payload.url || "/"), "https://example.com").pathname.slice(0, 500); } catch { urlPath = null; }
  const frames = stack
    ? stack.split("\n").slice(0, 20).map((line) => line.trim()).filter(Boolean)
    : [];
  const event = await prisma.errorEvent.create({
    data: {
      websiteId, issueId: issue.id, sessionId: input.sessionId, visitId: input.visitId,
      name, message, stack, frames, handled: payload.handled === true,
      tags: (payload.tags && typeof payload.tags === "object" ? payload.tags : {}) as object,
      urlPath,
      release: payload.release ? String(payload.release).slice(0, 80) : null,
      environment: payload.environment ? String(payload.environment).slice(0, 40) : null,
      browser: input.browser, os: input.os, device: input.device,
    },
  });
  return { issueId: issue.id, eventId: event.id };
}

// CSV writing with spreadsheet formula guarding: a cell starting with a
// formula character is prefixed so opening the file cannot run it.
export function csvCell(value: unknown) {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const EXPORT_COLUMNS = [
  "created_at", "event_type", "event_name", "url_path", "page_title",
  "referrer_domain", "utm_source", "utm_medium", "utm_campaign",
  "browser", "os", "device", "country", "distinct_id", "session_id", "visit_id",
  "revenue_amount", "revenue_currency",
] as const;

export async function exportRows(websiteId: string, start: Date, end: Date, limit = 50000) {
  const events = await prisma.websiteEvent.findMany({
    where: { websiteId, createdAt: { gte: start, lte: end } },
    orderBy: { createdAt: "asc" },
    take: limit,
    include: {
      session: { select: { browser: true, os: true, device: true, country: true, distinctId: true } },
      revenue: { select: { revenue: true, currency: true } },
    },
  });
  return events.map((event) => ({
    created_at: event.createdAt.toISOString(),
    event_type: event.eventType === 1 ? "pageview" : event.eventType === 2 ? "event"
      : event.eventType === 5 ? "performance" : `type-${event.eventType}`,
    event_name: event.eventName,
    url_path: event.urlPath,
    page_title: event.pageTitle,
    referrer_domain: event.referrerDomain,
    utm_source: event.utmSource,
    utm_medium: event.utmMedium,
    utm_campaign: event.utmCampaign,
    browser: event.session?.browser ?? null,
    os: event.session?.os ?? null,
    device: event.session?.device ?? null,
    country: event.session?.country ?? null,
    distinct_id: event.session?.distinctId ?? null,
    session_id: event.sessionId,
    visit_id: event.visitId,
    revenue_amount: event.revenue.length
      ? Math.round(event.revenue.reduce((sum, row) => sum + row.revenue, 0) * 100) / 100
      : null,
    revenue_currency: event.revenue[0]?.currency ?? null,
  }));
}

// Export truncation record. A capped export must say so in the file
// itself, so totals taken from it are never trusted by mistake.
export async function exportTotal(websiteId: string, start: Date, end: Date) {
  return prisma.websiteEvent.count({
    where: { websiteId, createdAt: { gte: start, lte: end } },
  });
}

export function exportMeta(rowsExported: number, total: number) {
  return { rowsExported, total, truncated: total > rowsExported };
}

export function exportFileName(
  siteName: string, start: Date, end: Date,
  rowsExported: number, total: number, format: string,
) {
  const name = siteName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "website";
  const from = start.toISOString().slice(0, 10);
  const to = end.toISOString().slice(0, 10);
  const capped = total > rowsExported ? "-truncated" : "";
  return `${name}-events-${from}-to-${to}-${rowsExported}-of-${total}${capped}.${format}`;
}

export function rowsToCsv(rows: Record<string, unknown>[]) {
  const lines = [EXPORT_COLUMNS.join(",")];
  for (const row of rows) lines.push(EXPORT_COLUMNS.map((col) => csvCell(row[col])).join(","));
  return lines.join("\n") + "\n";
}

export function rowsToNdjson(rows: Record<string, unknown>[]) {
  return rows.map((row) => JSON.stringify(row)).join("\n") + (rows.length ? "\n" : "");
}

export function exportSinkDir() {
  return process.env.PULSE_EXPORT_DIR || path.join(process.cwd(), "exports");
}

// Warehouse run: builds the real export file, then delivers it where the
// job says. Local jobs write to the server export folder. S3 jobs upload
// the file to the bucket. BigQuery jobs load the rows into the table.
// Nothing is staged locally for cloud jobs and called done.
export async function runExportJob(job: {
  id: string; websiteId: string; name: string; destination: string; format: string;
  config?: unknown;
}) {
  const end = new Date();
  const config = (job.config || {}) as Record<string, unknown>;
  const lookbackRaw = Number(config.lookbackDays);
  const lookbackDays = Number.isFinite(lookbackRaw)
    ? Math.min(365, Math.max(1, Math.round(lookbackRaw))) : 30;
  const start = new Date(end.getTime() - lookbackDays * 86400000);
  try {
    const rows = await exportRows(job.websiteId, start, end, 100000);
    const body = job.format === "csv" ? rowsToCsv(rows) : rowsToNdjson(rows);
    const stamp = end.toISOString().replace(/[:.]/g, "-");
    const safeName = job.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "export";
    const prefix = typeof config.prefix === "string"
      ? config.prefix.trim().replace(/^\/+|\/+$/g, "") : "";
    const fileName = `${prefix ? `${prefix}/` : ""}${safeName}-${stamp}.${job.format === "csv" ? "csv" : "ndjson"}`;
    let status = "written";
    let location = fileName;
    if (job.destination === "s3") {
      const result = await uploadToS3(
        config, fileName, body,
        job.format === "csv" ? "text/csv" : "application/x-ndjson",
      );
      status = "uploaded";
      location = result.location;
    } else if (job.destination === "bigquery") {
      const result = await loadToBigQuery(config, body, job.format);
      status = "loaded";
      location = result.location;
    } else {
      const dir = exportSinkDir();
      await mkdir(dir, { recursive: true });
      // Local files keep a flat name in the export folder; the prefix is
      // part of the name, never a path out of the folder.
      const flatName = fileName.replace(/\//g, "-");
      await writeFile(path.join(dir, flatName), body, "utf8");
      location = flatName;
    }
    const log = await prisma.pulseExportLog.create({
      data: {
        jobId: job.id, websiteId: job.websiteId, destination: job.destination,
        format: job.format, rowsExported: rows.length, bytes: Buffer.byteLength(body),
        status, fileName: location,
      },
    });
    await prisma.pulseExportJob.update({ where: { id: job.id }, data: { lastRunAt: end } });
    return log;
  } catch (error) {
    // Error text is scrubbed of anything that looks like a configured
    // secret before it lands in the log the UI shows.
    let message = error instanceof Error ? error.message : "Export failed";
    for (const value of Object.values(config)) {
      if (typeof value === "string" && value.length >= 8 && message.includes(value)) {
        message = message.split(value).join("[hidden]");
      }
    }
    const log = await prisma.pulseExportLog.create({
      data: {
        jobId: job.id, websiteId: job.websiteId, destination: job.destination,
        format: job.format, status: "failed",
        error: message.slice(0, 300),
      },
    });
    await prisma.pulseExportJob.update({ where: { id: job.id }, data: { lastRunAt: end } });
    return log;
  }
}

// Jobs with a schedule run from the cron endpoint. The slot is claimed by
// moving lastRunAt first, so two triggers cannot run the same job twice.
export async function runDueExports() {
  const jobs = await prisma.pulseExportJob.findMany({
    where: { enabled: true, website: { deletedAt: null } },
  });
  const now = new Date();
  const results = [];
  for (const job of jobs) {
    const config = (job.config || {}) as Record<string, unknown>;
    const scheduleHours = Number(config.scheduleHours) || 0;
    if (!scheduleHours) continue;
    const dueAt = job.lastRunAt
      ? job.lastRunAt.getTime() + scheduleHours * 3600000 : 0;
    if (dueAt > now.getTime()) continue;
    const claimed = await prisma.pulseExportJob.updateMany({
      where: { id: job.id, lastRunAt: job.lastRunAt },
      data: { lastRunAt: now },
    });
    if (claimed.count === 0) continue;
    const log = await runExportJob(job);
    results.push({ jobId: job.id, status: log.status, rowsExported: log.rowsExported });
  }
  return { due: results.length, results };
}

export function maskConfig(config: unknown) {
  const raw = (config || {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    out[key] = /secret|key|token|password|credential/i.test(key) && value ? "••••••••" : value;
  }
  return out;
}

export function mergeConfig(existing: unknown, incoming: unknown) {
  const before = (existing || {}) as Record<string, unknown>;
  const next = (incoming || {}) as Record<string, unknown>;
  const out: Record<string, unknown> = { ...before };
  for (const [key, value] of Object.entries(next)) {
    if (value === "••••••••" && before[key]) continue;
    if (value === "" || value === null) { delete out[key]; continue; }
    // Long enough for a service account private key; the request body cap
    // is the outer bound.
    out[key] = typeof value === "string" ? value.slice(0, 10000) : value;
  }
  return out;
}

// CSV import presets. Each preset names the columns it expects; unknown
// columns are ignored and missing required columns fail before any row is
// written.
export const IMPORT_PRESETS: Record<string, { label: string; columns: Record<string, string[]> }> = {
  pulse: {
    label: "Pulse export",
    columns: {
      timestamp: ["created_at", "timestamp"], path: ["url_path", "path"],
      event: ["event_name", "event"], referrer: ["referrer_domain", "referrer"],
      browser: ["browser"], os: ["os"], device: ["device"], country: ["country"],
      distinctId: ["distinct_id", "distinctId"], title: ["page_title", "title"],
    },
  },
  spreadsheet: {
    label: "Spreadsheet",
    columns: {
      timestamp: ["date", "timestamp", "time"], path: ["page", "path", "url"],
      event: ["event", "event name"], referrer: ["referrer", "source"],
      browser: ["browser"], os: ["os", "operating system"], device: ["device"],
      country: ["country"], distinctId: ["user id", "distinct id", "visitor"],
      title: ["title", "page title"],
    },
  },
  serverlog: {
    label: "Server log summary",
    columns: {
      timestamp: ["time", "timestamp"], path: ["path", "request"],
      event: ["event"], referrer: ["referer", "referrer"],
      browser: ["browser", "user agent"], os: ["os"], device: ["device"],
      country: ["country"], distinctId: ["visitor", "session"], title: ["title"],
    },
  },
};

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (quoted) throw new Error("CSV has an unterminated quoted field");
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

export function uuidFromString(input: string) {
  const hash = createHash("sha256").update(input).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}
