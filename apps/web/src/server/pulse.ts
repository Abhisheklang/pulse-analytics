import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import net from "net";
import tls from "tls";
import { prisma } from "./db";
import { periodDays } from "./period";
import { mapChunked } from "./parallel";
import { badRequest, forbidden, notFound, unauthorized } from "./errors";
import { accessibleWhere, getAuthUser } from "./auth";
import { appSecret } from "./app-secret";
import { twoFactorStatus } from "./twofactor";
import { getMetrics, getPageviews, getStats, parseRange } from "./analytics";
import { allGoalStats, performanceStats, revenueChart, revenueMetrics, revenueStats } from "./analytics/reports";
import { audit, csvCell } from "./wave5";
import { assertPublicUrl, assertUrlShape } from "./netguard";
import { buildReportPdf, pdfFileName } from "./pdf";
import {
  localeForWebsite, mailMoney, mailNumber, mt, type MailLocale,
} from "./mail-i18n";

export { assertPublicUrl, assertUrlShape };

// Pulse operator extras: roll-up, custom dashboards, alerts, digests,
// experiments, uptime, badge and status, webhooks, the ask assistant,
// insights, data quality, vitals, revenue tracking, SMTP settings,
// the scheduler and the audit log.
//
// Delivery goes to the channel the operator configured. Outbound URLs are
// checked before any request is made: only http and https, no credentials
// in the URL, and private or reserved addresses are refused unless the
// operator sets PULSE_ALLOW_LOCAL_SINKS=true for local testing.

export const CHANNELS = ["webhook", "slack", "discord", "telegram", "email"] as const;
export type Channel = typeof CHANNELS[number];

export function maskSecret(value: string | null | undefined) {
  return value ? "••••••••" : null;
}

export function presentChannel(row: { channel: string; channelTarget: string; channelSecret: string | null }) {
  return {
    channel: row.channel,
    channelTarget: row.channelTarget,
    channelSecret: maskSecret(row.channelSecret),
    hasChannelSecret: Boolean(row.channelSecret),
  };
}

export function validateChannelInput(body: Record<string, unknown>) {
  const channel = String(body.channel || "webhook");
  if (!(CHANNELS as readonly string[]).includes(channel)) throw badRequest("Choose a delivery channel");
  const channelTarget = String(body.channelTarget || "").trim().slice(0, 500);
  if (!channelTarget) throw badRequest("Add where this should be delivered");
  if (channel === "email" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(channelTarget)) {
    throw badRequest("That email address does not look right");
  }
  if (["webhook", "slack", "discord"].includes(channel)) assertUrlShape(channelTarget);
  const rawSecret = body.channelSecret === undefined || body.channelSecret === null
    ? undefined : String(body.channelSecret).trim().slice(0, 500);
  if (channel === "telegram" && !rawSecret) {
    throw badRequest("Telegram needs the bot token as well as the chat id");
  }
  return { channel, channelTarget, channelSecret: rawSecret };
}

async function postJson(url: string, payload: unknown, headers: Record<string, string> = {}) {
  const checked = await assertPublicUrl(url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(checked, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(payload),
      redirect: "manual",
      signal: controller.signal,
    });
    await res.body?.cancel().catch(() => undefined);
    return { ok: res.status >= 200 && res.status < 300, status: res.status };
  } finally {
    clearTimeout(timer);
  }
}

export type DeliveryResult = { delivered: boolean; status: string };

// Sends one message over a configured channel. Failures come back as a
// plain status string for the log; nothing here throws to the caller.
export type PdfAttachment = { fileName: string; content: Buffer };

export async function deliver(
  channel: string, target: string, secret: string | null,
  title: string, text: string, csv?: string, pdf?: PdfAttachment,
): Promise<DeliveryResult> {
  try {
    if (channel === "webhook") {
      const body = JSON.stringify({ title, text, ...(csv ? { csv } : {}) });
      const headers: Record<string, string> = {};
      if (secret) {
        headers["x-pulse-signature"] = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
      }
      const checked = await assertPublicUrl(target);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      try {
        const res = await fetch(checked, {
          method: "POST",
          headers: { "content-type": "application/json", ...headers },
          body, redirect: "manual", signal: controller.signal,
        });
        await res.body?.cancel().catch(() => undefined);
        return { delivered: res.status >= 200 && res.status < 300, status: `HTTP ${res.status}` };
      } finally { clearTimeout(timer); }
    }
    if (channel === "slack") {
      const result = await postJson(target, { text: `*${title}*\n${text}` });
      return { delivered: result.ok, status: `HTTP ${result.status}` };
    }
    if (channel === "discord") {
      const result = await postJson(target, { content: `**${title}**\n${text}`.slice(0, 1900) });
      return { delivered: result.ok, status: `HTTP ${result.status}` };
    }
    if (channel === "telegram") {
      if (!secret) return { delivered: false, status: "Telegram bot token is missing" };
      const result = await postJson(
        `https://api.telegram.org/bot${encodeURIComponent(secret)}/sendMessage`,
        { chat_id: target, text: `${title}\n${text}`.slice(0, 4000) },
      );
      return { delivered: result.ok, status: `HTTP ${result.status}` };
    }
    if (channel === "email") {
      // Logged and suppression-checked. Dynamic import avoids a cycle:
      // email-log builds on sendEmail above. A PDF attachment still goes
      // direct, since the log wrapper carries text and CSV only.
      if (pdf) {
        await sendEmail(target, title, text, csv, pdf);
        return { delivered: true, status: "sent" };
      }
      const { sendLoggedEmail } = await import("./email-log");
      const result = await sendLoggedEmail({
        to: target, subject: title, text, kind: "delivery", csv,
      });
      return {
        delivered: result.delivered,
        status: result.status === "sent" ? "sent"
          : result.status === "suppressed" ? "suppressed"
          : (result.error || "failed").slice(0, 200),
      };
    }
    return { delivered: false, status: "Unknown channel" };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Delivery failed";
    return { delivered: false, status: message.slice(0, 200) };
  }
}

// The SMTP password is encrypted at rest under an APP_SECRET-derived
// key. Rows written before this carry plaintext; those still read, and
// the next settings save rewrites them encrypted.
const smtpKey = () => createHash("sha256").update(`pulse-smtp:${appSecret()}`).digest();

export function encryptSmtpPassword(plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", smtpKey(), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["enc1", iv.toString("base64"), cipher.getAuthTag().toString("base64"),
    body.toString("base64")].join(":");
}

export function decryptSmtpPassword(stored: string | null | undefined): string {
  if (!stored) return "";
  if (!stored.startsWith("enc1:")) return stored;
  const [, iv, tag, body] = stored.split(":");
  const decipher = createDecipheriv("aes-256-gcm", smtpKey(), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(body, "base64")), decipher.final(),
  ]).toString("utf8");
}

// Minimal SMTP sender for the operator mail settings. Supports implicit
// TLS, STARTTLS upgrade and AUTH LOGIN. Credentials are never sent over
// a plaintext connection: if the server does not offer STARTTLS and the
// connection is not already TLS, sending fails instead of falling back.
// An operator running a local plaintext relay can opt in explicitly with
// PULSE_SMTP_ALLOW_PLAINTEXT_AUTH=1. The CSV digest rides as an
// attachment when present.
export async function sendEmail(to: string, subject: string, text: string, csv?: string, pdf?: PdfAttachment) {
  const settings = await prisma.pulseSettings.findUnique({ where: { id: 1 } });
  if (!settings?.smtpHost || !settings.fromEmail) {
    throw new Error("Email is not set up yet. Add the mail server under Operations.");
  }
  const host = settings.smtpHost;
  const port = settings.smtpPort || 587;
  const envelopeAddress = (value: string, what: string) => {
    const clean = value.replace(/[\r\n<>\s]/g, "");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) {
      throw new Error(`The ${what} address does not look like an email address`);
    }
    return clean;
  };
  const fromAddress = envelopeAddress(settings.fromEmail, "from");
  const toAddress = envelopeAddress(to, "recipient");
  const smtpPassword = decryptSmtpPassword(settings.smtpPassword);
  const cleanHeader = (value: string) => value.replace(/[\r\n]+/g, " ").trim();
  const from = settings.fromName
    ? `${cleanHeader(settings.fromName)} <${cleanHeader(settings.fromEmail)}>`
    : cleanHeader(settings.fromEmail);
  const boundary = `pulse-${randomBytes(8).toString("hex")}`;
  const headers = [
    `From: ${from}`, `To: ${cleanHeader(to)}`, `Subject: ${cleanHeader(subject)}`,
    "MIME-Version: 1.0",
  ];
  let body: string;
  if (csv || pdf) {
    headers.push(`Content-Type: multipart/mixed; boundary="${boundary}"`);
    const parts = [
      `--${boundary}`, "Content-Type: text/plain; charset=utf-8", "", text, "",
    ];
    if (csv) {
      parts.push(
        `--${boundary}`, "Content-Type: text/csv; name=\"pulse-digest.csv\"",
        "Content-Disposition: attachment; filename=\"pulse-digest.csv\"",
        "Content-Transfer-Encoding: base64", "",
        Buffer.from(csv).toString("base64").replace(/(.{76})/g, "$1\r\n"),
      );
    }
    if (pdf) {
      const safeName = pdf.fileName.replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 80);
      parts.push(
        `--${boundary}`, `Content-Type: application/pdf; name="${safeName}"`,
        `Content-Disposition: attachment; filename="${safeName}"`,
        "Content-Transfer-Encoding: base64", "",
        pdf.content.toString("base64").replace(/(.{76})/g, "$1\r\n"),
      );
    }
    parts.push(`--${boundary}--`, "");
    body = parts.join("\r\n");
  } else {
    headers.push("Content-Type: text/plain; charset=utf-8");
    body = text;
  }
  const message = `${headers.join("\r\n")}\r\n\r\n${body.replace(/\r?\n/g, "\r\n")}`;

  await new Promise<void>((resolve, reject) => {
    let socket: net.Socket | tls.TLSSocket;
    let buffer = "";
    let step = 0;
    let upgraded = false;
    const fail = (error: Error) => { try { socket.destroy(); } catch { /* already closed */ } reject(error); };
    const timer = setTimeout(() => fail(new Error("The mail server took too long to answer")), 10000);

    const send = (line: string) => socket.write(`${line}\r\n`);
    const commands: (() => void)[] = [
      () => send("EHLO pulse"),
      () => {
        if (!settings.smtpSecure && !upgraded && buffer.includes("STARTTLS")) {
          send("STARTTLS");
          step = -2; // next reply triggers the TLS upgrade
          return;
        }
        if (settings.smtpUser) {
          const encrypted = Boolean(settings.smtpSecure) || upgraded;
          if (!encrypted && process.env.PULSE_SMTP_ALLOW_PLAINTEXT_AUTH !== "1") {
            fail(new Error(
              "The mail server does not offer STARTTLS, so Pulse refused to send the mail password over a plaintext connection. Enable TLS on the mail server, or set PULSE_SMTP_ALLOW_PLAINTEXT_AUTH=1 for a trusted local relay.",
            ));
            return;
          }
          send("AUTH LOGIN");
          return;
        }
        send(`MAIL FROM:<${fromAddress}>`);
        step = 5; // next reply goes straight to RCPT TO
      },
      () => send(Buffer.from(settings.smtpUser || "").toString("base64")),
      () => send(Buffer.from(smtpPassword).toString("base64")),
      () => { send(`MAIL FROM:<${fromAddress}>`); },
      () => send(`RCPT TO:<${toAddress}>`),
      () => send("DATA"),
      () => { socket.write(`${message.replace(/^\./gm, "..")}\r\n.\r\n`); },
      () => send("QUIT"),
      () => { clearTimeout(timer); socket.end(); resolve(); },
    ];

    const onData = (chunk: Buffer) => {
      buffer += chunk.toString();
      if (!/\r\n$/.test(buffer) && !buffer.includes("\n")) return;
      const lines = buffer.trim().split(/\r?\n/);
      const last = lines[lines.length - 1];
      if (/^\d{3}-/.test(last)) return; // multi-line reply still coming
      const code = Number(last.slice(0, 3));
      const reply = buffer;
      buffer = "";
      if (step === -2) {
        if (code !== 220) return fail(new Error(`Mail server refused STARTTLS (${code})`));
        upgraded = true;
        socket.removeAllListeners("data");
        const secure = tls.connect({ socket: socket as net.Socket, servername: host }, () => {
          socket = secure;
          secure.on("data", onData);
          secure.on("error", fail);
          step = 0;
          send("EHLO pulse");
          step = 1;
        });
        secure.on("error", fail);
        return;
      }
      if (code >= 400) return fail(new Error(`Mail server said ${code}: ${reply.trim().slice(0, 160)}`));
      const next = commands[step];
      step += 1;
      if (next) next();
    };

    socket = settings.smtpSecure
      ? tls.connect({ host, port, servername: host })
      : net.connect({ host, port });
    socket.on("data", onData);
    socket.on("error", (error) => { clearTimeout(timer); reject(error); });
  });
}

export async function filterBotsFor(websiteId: string) {
  if (process.env.DISABLE_BOT_CHECK) return false;
  const setting = await prisma.pulseSiteSetting.findUnique({
    where: { websiteId }, select: { filterBots: true },
  });
  return setting?.filterBots !== false;
}

export async function siteTotals(websiteId: string, start: Date, end: Date) {
  const botClause = (await filterBotsFor(websiteId)) ? "AND s.is_bot = false" : "";
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT COUNT(*) FILTER (WHERE e.event_type = 1)::bigint AS pageviews,
            COUNT(DISTINCT e.session_id)::bigint AS visitors,
            COUNT(DISTINCT e.visit_id)::bigint AS visits
     FROM website_event e JOIN session s ON s.id = e.session_id
     WHERE e.website_id = $1::uuid AND e.created_at >= $2 AND e.created_at <= $3 ${botClause}`,
    websiteId, start, end,
  );
  const visitRows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT COUNT(*) FILTER (WHERE pageviews <= 1)::bigint AS bounces, COUNT(*)::bigint AS visits
     FROM (
       SELECT e.visit_id, COUNT(*) FILTER (WHERE e.event_type = 1) AS pageviews
       FROM website_event e JOIN session s ON s.id = e.session_id
       WHERE e.website_id = $1::uuid AND e.created_at >= $2 AND e.created_at <= $3 ${botClause}
       GROUP BY e.visit_id
     ) per_visit`,
    websiteId, start, end,
  );
  const visits = Number(rows[0].visits);
  const bounces = Number(visitRows[0].bounces);
  return {
    pageviews: Number(rows[0].pageviews),
    visitors: Number(rows[0].visitors),
    visits,
    bounces,
    bounceRate: visits ? Math.round((bounces / visits) * 100) : 0,
  };
}

// Anomaly note: one plain line for the overview. Pageviews in the last
// 24 hours against the daily average of the 7 days before that. It only
// calls traffic unusual when the move is at least 30 percent and at least
// 20 pageviews, so small sites do not get noise. When one referrer
// explains most of the move, the line names it.
export async function anomalyNote(websiteId: string, locale: MailLocale = "en") {
  const end = new Date();
  const dayMs = 86400000;
  const buckets: number[] = [];
  for (let i = 7; i >= 0; i--) {
    const bucketEnd = new Date(end.getTime() - i * dayMs);
    const bucketStart = new Date(bucketEnd.getTime() - dayMs);
    const totals = await siteTotals(websiteId, bucketStart, bucketEnd);
    buckets.push(totals.pageviews);
  }
  const current = buckets[7];
  const baselineDays = buckets.slice(0, 7);
  const baseline = baselineDays.reduce((sum, value) => sum + value, 0) / 7;
  const roundedBaseline = Math.round(baseline);
  if (baseline < 10) {
    return {
      status: "low-data", current, baseline: roundedBaseline, changePct: null,
      driver: null,
      note: mt(locale, "Not enough traffic yet to call the last 24 hours unusual."),
    };
  }
  const changePct = Math.round(((current - baseline) / baseline) * 100);
  const diff = current - baseline;
  if (Math.abs(changePct) < 30 || Math.abs(diff) < 20) {
    return {
      status: "normal", current, baseline: roundedBaseline, changePct,
      driver: null,
      note: mt(locale, "Traffic in the last 24 hours is in line with the week before."),
    };
  }
  const rising = diff > 0;
  const botClause = (await filterBotsFor(websiteId)) ? "AND s.is_bot = false" : "";
  const referrerRows = await prisma.$queryRawUnsafe<
    { domain: string; current_count: bigint; baseline_count: bigint }[]
  >(
    `SELECT COALESCE(e.referrer_domain, '') AS domain,
            COUNT(*) FILTER (WHERE e.created_at > $2)::bigint AS current_count,
            COUNT(*) FILTER (WHERE e.created_at <= $2)::bigint AS baseline_count
     FROM website_event e JOIN session s ON s.id = e.session_id
     WHERE e.website_id = $1::uuid AND e.event_type = 1
       AND e.created_at > $3 AND e.created_at <= $4
       ${botClause}
     GROUP BY domain`,
    websiteId,
    new Date(end.getTime() - dayMs),
    new Date(end.getTime() - 8 * dayMs),
    end,
  );
  let driver: string | null = null;
  let bestShare = 0;
  for (const row of referrerRows) {
    if (!row.domain) continue;
    const delta = Number(row.current_count) - Number(row.baseline_count) / 7;
    const share = delta / diff;
    if (share > bestShare) { bestShare = share; driver = row.domain; }
  }
  if (bestShare < 0.4) driver = null;
  const note = driver
    ? mt(locale, rising
        ? "Pageviews in the last 24 hours are {0}% above the daily average of the week before, mostly from {1}."
        : "Pageviews in the last 24 hours are {0}% below the daily average of the week before, mostly on traffic from {1}.",
        [Math.abs(changePct), driver])
    : mt(locale, rising
        ? "Pageviews in the last 24 hours are {0}% above the daily average of the week before."
        : "Pageviews in the last 24 hours are {0}% below the daily average of the week before.",
        [Math.abs(changePct)]);
  return {
    status: rising ? "spike" : "drop",
    current, baseline: roundedBaseline, changePct, driver, note,
  };
}

export async function rollup(user: { id: string; role: string }, query: URLSearchParams) {
  const days = periodDays(query);
  const end = new Date();
  const start = new Date(end.getTime() - days * 86400000);
  const prevStart = new Date(start.getTime() - days * 86400000);
  const websites = await prisma.website.findMany({
    where: { deletedAt: null, ...(await accessibleWhere(user)) },
    orderBy: { name: "asc" },
    select: { id: true, name: true, domain: true },
  });
  const sites = await mapChunked(websites, 10, async (site) => {
    const [current, previous] = await Promise.all([
      siteTotals(site.id, start, end),
      siteTotals(site.id, prevStart, start),
    ]);
    return { ...site, ...current, previous };
  });
  const totals = sites.reduce(
    (acc, site) => ({
      pageviews: acc.pageviews + site.pageviews,
      visitors: acc.visitors + site.visitors,
      visits: acc.visits + site.visits,
      bounces: acc.bounces + site.bounces,
    }),
    { pageviews: 0, visitors: 0, visits: 0, bounces: 0 },
  );
  const previousTotals = sites.reduce(
    (acc, site) => ({
      pageviews: acc.pageviews + site.previous.pageviews,
      visitors: acc.visitors + site.previous.visitors,
      visits: acc.visits + site.previous.visits,
    }),
    { pageviews: 0, visitors: 0, visits: 0 },
  );
  let trend: { x: string; pageviews: number; visitors: number }[] = [];
  if (websites.length) {
    const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
      `SELECT date_trunc('day', created_at) AS day,
              COUNT(*) FILTER (WHERE event_type = 1)::bigint AS pageviews,
              COUNT(DISTINCT session_id)::bigint AS visitors
       FROM website_event
       WHERE website_id = ANY($1::uuid[]) AND created_at >= $2 AND created_at <= $3
       GROUP BY day ORDER BY day`,
      websites.map((site) => site.id), start, end,
    );
    const byDay = new Map(rows.map((row) => [
      new Date(row.day as Date).toISOString().slice(0, 10), row,
    ]));
    trend = Array.from({ length: days }, (_, index) => {
      const day = new Date(end.getTime() - (days - 1 - index) * 86400000);
      const row = byDay.get(day.toISOString().slice(0, 10));
      return {
        x: day.toISOString(),
        pageviews: row ? Number(row.pageviews) : 0,
        visitors: row ? Number(row.visitors) : 0,
      };
    });
  }
  return {
    days,
    totals: {
      ...totals,
      bounceRate: totals.visits ? Math.round((totals.bounces / totals.visits) * 100) : 0,
      previous: previousTotals,
    },
    sites: sites.sort((a, b) => b.visitors - a.visitors),
    trend,
  };
}

// Custom dashboards: a named set of widgets over sites the owner can see.
export const WIDGET_TYPES = [
  "visitors", "pageviews", "visits", "bounce", "trend",
  "top-pages", "top-referrers", "top-countries", "device-split", "revenue", "online",
] as const;

export type DashboardWidget = { id: string; type: string; websiteId: string; title?: string };

export function parseDashboardLayout(raw: unknown): { columns: number; widgets: DashboardWidget[] } {
  const layout = (raw || {}) as Record<string, unknown>;
  const columns = [1, 2, 3].includes(Number(layout.columns)) ? Number(layout.columns) : 2;
  const widgetsRaw = Array.isArray(layout.widgets) ? layout.widgets : [];
  if (widgetsRaw.length > 24) throw badRequest("A dashboard can hold at most 24 widgets");
  const widgets = widgetsRaw.map((entry, index) => {
    const widget = (entry || {}) as Record<string, unknown>;
    const type = String(widget.type || "");
    if (!(WIDGET_TYPES as readonly string[]).includes(type)) throw badRequest(`Unknown widget type: ${type}`);
    const websiteId = String(widget.websiteId || "");
    if (!/^[0-9a-f-]{36}$/i.test(websiteId)) throw badRequest("Each widget needs a website");
    return {
      id: String(widget.id || `widget-${index + 1}`).slice(0, 60),
      type, websiteId,
      title: widget.title ? String(widget.title).slice(0, 100) : undefined,
    };
  });
  return { columns, widgets };
}

export function presentDashboard(row: {
  id: string; name: string; layout: unknown; createdAt: Date; updatedAt: Date;
}) {
  return {
    id: row.id, name: row.name,
    layout: parseDashboardLayout(row.layout),
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
  };
}

export async function dashboardData(
  user: { id: string; role: string }, dashboardId: string, query: URLSearchParams,
) {
  const row = await prisma.pulseCustomDashboard.findFirst({
    where: { id: dashboardId, userId: user.id },
  });
  if (!row) throw notFound("Dashboard not found");
  const layout = parseDashboardLayout(row.layout);
  const days = periodDays(query);
  const end = new Date();
  const start = new Date(end.getTime() - days * 86400000);
  const accessible = await prisma.website.findMany({
    where: { deletedAt: null, ...(await accessibleWhere(user)) },
    select: { id: true, name: true, resetAt: true },
  });
  const byId = new Map(accessible.map((site) => [site.id, site]));
  const widgets = [];
  for (const widget of layout.widgets) {
    const site = byId.get(widget.websiteId);
    if (!site) {
      widgets.push({ ...widget, websiteName: null, error: "This website is not available to you" });
      continue;
    }
    const params = new URLSearchParams({
      startAt: String(start.getTime()), endAt: String(end.getTime()),
    });
    const range = parseRange(params);
    let value: unknown = null;
    if (["visitors", "pageviews", "visits", "bounce"].includes(widget.type)) {
      const stats = await getStats(site.id, range, params, site.resetAt);
      value = widget.type === "bounce"
        ? { value: stats.visits.value ? Math.round((stats.bounces.value / stats.visits.value) * 100) : 0, prev: stats.visits.prev ? Math.round((stats.bounces.prev / stats.visits.prev) * 100) : 0 }
        : stats[widget.type as "visitors" | "pageviews" | "visits"];
    } else if (widget.type === "trend") {
      value = await getPageviews(site.id, range, params, site.resetAt);
    } else if (widget.type.startsWith("top-") || widget.type === "device-split") {
      const type = widget.type === "top-pages" ? "path"
        : widget.type === "top-referrers" ? "referrer"
          : widget.type === "top-countries" ? "country" : "device";
      const metricParams = new URLSearchParams(params);
      metricParams.set("type", type);
      metricParams.set("limit", "6");
      value = await getMetrics(site.id, range, metricParams, site.resetAt);
    } else if (widget.type === "revenue") {
      const setting = await prisma.pulseSiteSetting.findUnique({ where: { websiteId: site.id } });
      const revenueParams = new URLSearchParams(params);
      revenueParams.set("currency", setting?.revenueCurrency || "USD");
      const stats = await revenueStats({ id: site.id, resetAt: site.resetAt }, revenueParams);
      value = { ...stats.total, currency: stats.currency, transactions: stats.transactions.value };
    } else if (widget.type === "online") {
      const since = new Date(Date.now() - 5 * 60000);
      const rows = await prisma.$queryRawUnsafe<{ visitors: bigint }[]>(
        `SELECT COUNT(DISTINCT session_id)::bigint AS visitors FROM website_event
         WHERE website_id = $1::uuid AND created_at >= $2`,
        site.id, since,
      );
      value = { value: Number(rows[0].visitors) };
    }
    widgets.push({ ...widget, websiteName: site.name, value });
  }
  return { id: row.id, name: row.name, days, layout, widgets };
}

export async function onboardingState(user: { id: string; role: string; passwordChangeRequired: boolean }) {
  const row = await prisma.pulseOnboarding.upsert({
    where: { userId: user.id }, create: { userId: user.id }, update: {},
  });
  const websites = await prisma.website.findMany({
    where: { deletedAt: null, ...(await accessibleWhere(user)) },
    select: { id: true, name: true },
  });
  const traffic = websites.length
    ? await prisma.websiteEvent.count({ where: { websiteId: { in: websites.map((s) => s.id) } } })
    : 0;
  const steps = [
    {
      key: "password", label: "Set your own password",
      done: row.passwordChanged || !user.passwordChangeRequired,
      hint: "The first admin password should not stay in use.",
    },
    {
      key: "website", label: "Add your first website",
      done: websites.length > 0,
      hint: "A website entry gives you the tracking snippet and its own screens.",
      href: "/websites",
    },
    {
      key: "snippet", label: "Put the tracking snippet on your site",
      done: row.snippetConfirmed || traffic > 0,
      hint: "One script tag in the head of your site. Confirm here once it is in.",
      manual: true,
    },
    {
      key: "traffic", label: "See the first visit arrive",
      done: traffic > 0,
      hint: "Open your site once, then check the overview or realtime screen.",
      href: websites.length ? `/websites/${websites[0].id}/realtime` : "/websites",
    },
  ];
  return {
    dismissed: row.dismissed,
    passwordChanged: row.passwordChanged,
    snippetConfirmed: row.snippetConfirmed,
    websiteCount: websites.length,
    hasTraffic: traffic > 0,
    steps,
    complete: steps.every((step) => step.done),
  };
}

function tokenMatches(expected: string | null, given: string | null) {
  if (!expected || !given) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function badgeData(websiteId: string, token: string | null) {
  const [website, setting] = await Promise.all([
    prisma.website.findFirst({ where: { id: websiteId, deletedAt: null } }),
    prisma.pulseSiteSetting.findUnique({ where: { websiteId } }),
  ]);
  if (!website || !setting?.badgeEnabled || !tokenMatches(setting.badgeToken, token)) return null;
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const totals = await siteTotals(websiteId, start, new Date());
  return { website, visitorsToday: totals.visitors, pageviewsToday: totals.pageviews };
}

export function badgeSvg(name: string, visitors: number) {
  const escape = (value: string) => value.replace(/[<>&"]/g, (ch) => (
    { "<": "&lt;", ">": "&gt;", "&": "&amp;", "\"": "&quot;" }[ch] as string
  ));
  const label = escape(name.slice(0, 28));
  const value = `${visitors.toLocaleString()} visitors today`;
  const width = 150 + value.length * 7;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="28" role="img" aria-label="${label}: ${value}">
  <rect width="${width}" height="28" rx="8" fill="#1e1b4b"/>
  <path d="M10 14h5l2.5-6 4 12 2.5-6h4" fill="none" stroke="#38bdf8" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  <text x="36" y="18" font-family="system-ui,sans-serif" font-size="13" fill="#ffffff">${label} · ${value}</text>
</svg>`;
}

export async function statusData(websiteId: string, token: string | null) {
  const badge = await badgeData(websiteId, token);
  if (!badge) return null;
  const monitor = await prisma.pulseUptimeMonitor.findUnique({ where: { websiteId } });
  const now = Date.now();
  const checks = monitor
    ? await prisma.pulseUptimeCheck.findMany({
      where: { websiteId, createdAt: { gte: new Date(now - 30 * 86400000) } },
      orderBy: { createdAt: "desc" }, take: 200,
    })
    : [];
  const uptimeFor = (since: number) => {
    const rows = checks.filter((check) => check.createdAt.getTime() >= since);
    if (!rows.length) return null;
    return Math.round((rows.filter((check) => check.up).length / rows.length) * 1000) / 10;
  };
  const incidents = monitor
    ? await prisma.pulseUptimeIncident.findMany({
      where: { websiteId }, orderBy: { startedAt: "desc" }, take: 10,
    })
    : [];
  const latest = checks[0] || null;
  return {
    name: badge.website.name,
    domain: badge.website.domain,
    state: !monitor ? "not-monitored" : latest ? (latest.up ? "up" : "down") : "no-checks-yet",
    lastCheckedAt: latest?.createdAt.toISOString() ?? null,
    lastStatus: latest?.status ?? null,
    lastResponseMs: latest?.responseMs ?? null,
    uptime24h: uptimeFor(now - 86400000),
    uptime30d: uptimeFor(now - 30 * 86400000),
    downtime24hMinutes: downtimeMinutes(incidents, now - 86400000, now),
    downtime30dMinutes: downtimeMinutes(incidents, now - 30 * 86400000, now),
    recentChecks: checks.slice(0, 20).map((check) => ({
      up: check.up, status: check.status, responseMs: check.responseMs,
      error: check.error, createdAt: check.createdAt.toISOString(),
    })),
    incidents: incidents.map((incident) => ({
      startedAt: incident.startedAt.toISOString(),
      endedAt: incident.endedAt?.toISOString() ?? null,
    })),
  };
}

export function newBadgeToken() {
  return randomBytes(18).toString("base64url");
}

// Alerts watch pageviews or visitors over a trailing window against the
// window before it. Every evaluation is logged, fired or not. After a rule
// fires it stays quiet for its cooldown, so a condition that holds for hours
// sends one message, not one per scheduler check. The cooldown is claimed
// with a conditional update before delivery, so two checks running at the
// same time cannot both send.
export function alertCooldownUntil(rule: {
  cooldownMinutes: number; lastFiredAt: Date | null;
}) {
  if (!rule.cooldownMinutes || !rule.lastFiredAt) return null;
  const until = new Date(rule.lastFiredAt.getTime() + rule.cooldownMinutes * 60000);
  return until.getTime() > Date.now() ? until : null;
}

export function presentAlertRule(rule: {
  id: string; name: string; metric: string; condition: string; threshold: number;
  windowHours: number; channel: string; channelTarget: string; channelSecret: string | null;
  enabled: boolean; cooldownMinutes: number; lastFiredAt: Date | null; createdAt: Date;
}) {
  return {
    id: rule.id, name: rule.name, metric: rule.metric, condition: rule.condition,
    threshold: rule.threshold, windowHours: rule.windowHours,
    ...presentChannel(rule), enabled: rule.enabled,
    cooldownMinutes: rule.cooldownMinutes,
    cooldownUntil: alertCooldownUntil(rule)?.toISOString() ?? null,
    lastFiredAt: rule.lastFiredAt?.toISOString() ?? null,
    createdAt: rule.createdAt.toISOString(),
  };
}

export async function evaluateAlertRule(rule: {
  id: string; websiteId: string; name: string; metric: string; condition: string;
  threshold: number; windowHours: number; channel: string; channelTarget: string;
  channelSecret: string | null; cooldownMinutes: number; lastFiredAt: Date | null;
}) {
  const website = await prisma.website.findFirst({
    where: { id: rule.websiteId, deletedAt: null }, select: { name: true },
  });
  const end = new Date();
  const start = new Date(end.getTime() - rule.windowHours * 3600000);
  const prevStart = new Date(start.getTime() - rule.windowHours * 3600000);
  const [current, baseline] = await Promise.all([
    siteTotals(rule.websiteId, start, end),
    siteTotals(rule.websiteId, prevStart, start),
  ]);
  const currentValue = rule.metric === "visitors" ? current.visitors : current.pageviews;
  const baselineValue = rule.metric === "visitors" ? baseline.visitors : baseline.pageviews;
  const changePct = baselineValue
    ? Math.round(((currentValue - baselineValue) / baselineValue) * 1000) / 10
    : currentValue > 0 ? 100 : 0;
  let conditionMet = false;
  if (rule.condition === "spike") conditionMet = baselineValue > 0 && changePct >= rule.threshold;
  else if (rule.condition === "drop") conditionMet = baselineValue > 0 && changePct <= -rule.threshold;
  else if (rule.condition === "above") conditionMet = currentValue > rule.threshold;
  else if (rule.condition === "below") conditionMet = currentValue < rule.threshold;
  else if (rule.condition === "nodata") conditionMet = currentValue === 0;
  const metricLabel = rule.metric === "visitors" ? "visitors" : "pageviews";
  // Claim the cooldown slot before delivering. The conditional update only
  // succeeds when the last fire is older than the cooldown, so a second
  // check racing this one sees the fresh timestamp and stays quiet. A
  // failed delivery still counts as the fire for cooldown purposes: the
  // attempt is logged, and retrying every check would be the spam the
  // cooldown exists to stop.
  let suppressed = false;
  let cooldownUntil: Date | null = null;
  if (conditionMet && rule.cooldownMinutes > 0) {
    const cutoff = new Date(end.getTime() - rule.cooldownMinutes * 60000);
    const claimed = await prisma.pulseAlertRule.updateMany({
      where: { id: rule.id, OR: [{ lastFiredAt: null }, { lastFiredAt: { lte: cutoff } }] },
      data: { lastFiredAt: end },
    });
    if (claimed.count === 0) {
      suppressed = true;
      const fresh = await prisma.pulseAlertRule.findUnique({
        where: { id: rule.id }, select: { lastFiredAt: true },
      });
      cooldownUntil = fresh?.lastFiredAt
        ? new Date(fresh.lastFiredAt.getTime() + rule.cooldownMinutes * 60000)
        : null;
    }
  } else if (conditionMet) {
    await prisma.pulseAlertRule.update({ where: { id: rule.id }, data: { lastFiredAt: end } });
  }
  const fired = conditionMet && !suppressed;
  const baseMessage = conditionMet
    ? `${website?.name || "Website"}: ${metricLabel} ${rule.condition === "nodata" ? "stopped" : `reached ${currentValue.toLocaleString()}`} in the last ${rule.windowHours} hours (previous window ${baselineValue.toLocaleString()}, ${changePct >= 0 ? "+" : ""}${changePct}%). Rule: ${rule.name}.`
    : `${metricLabel} ${currentValue.toLocaleString()} in the last ${rule.windowHours} hours, previous window ${baselineValue.toLocaleString()} (${changePct >= 0 ? "+" : ""}${changePct}%). Rule did not fire.`;
  const cooldownText = cooldownUntil
    ? cooldownUntil.toLocaleString("en-GB", {
        timeZone: "UTC", day: "numeric", month: "short", year: "numeric",
        hour: "2-digit", minute: "2-digit", hourCycle: "h23",
      }) + " UTC"
    : null;
  const message = suppressed
    ? `${baseMessage} Not sent again: this rule is in its cooldown${cooldownText ? ` until ${cooldownText}` : ""}.`
    : baseMessage;
  let delivered = false;
  let deliveryStatus = suppressed ? "cooldown" : "not-sent";
  if (fired) {
    // Email reads in the website owner language. The alert log keeps
    // the English message, so every viewer sees it in their language.
    const locale = rule.channel === "email"
      ? await localeForWebsite(rule.websiteId) : "en";
    const metricWord = mt(locale, metricLabel);
    const changeText = `${changePct >= 0 ? "+" : ""}${changePct}`;
    const mailMessage = locale === "en" ? message
      : rule.condition === "nodata"
        ? mt(locale, "{0}: {1} stopped in the last {2} hours (previous window {3}, {4}%). Rule: {5}.",
            [website?.name || "Website", metricWord, rule.windowHours,
             mailNumber(locale, baselineValue), changeText, rule.name])
        : mt(locale, "{0}: {1} reached {2} in the last {3} hours (previous window {4}, {5}%). Rule: {6}.",
            [website?.name || "Website", metricWord, mailNumber(locale, currentValue),
             rule.windowHours, mailNumber(locale, baselineValue), changeText, rule.name]);
    const result = await deliver(rule.channel, rule.channelTarget, rule.channelSecret,
      mt(locale, "Pulse alert: {0}", [rule.name]), mailMessage);
    delivered = result.delivered;
    deliveryStatus = result.status;
  }
  const log = await prisma.pulseAlertLog.create({
    data: {
      ruleId: rule.id, websiteId: rule.websiteId, fired, message,
      currentValue, baselineValue, delivered, channel: rule.channel, deliveryStatus,
    },
  });
  return {
    ruleId: rule.id, fired, conditionMet, suppressed,
    cooldownUntil: cooldownUntil?.toISOString() ?? null,
    currentValue, baselineValue, changePct, delivered, deliveryStatus, logId: log.id,
  };
}

export async function evaluateAllAlerts() {
  const rules = await prisma.pulseAlertRule.findMany({
    where: { enabled: true, website: { deletedAt: null } },
  });
  const results = [];
  for (const rule of rules) results.push(await evaluateAlertRule(rule));
  return { evaluated: results.length, fired: results.filter((r) => r.fired).length, results };
}

// Scheduled digests: a daily or weekly summary with a CSV of top pages.
// A weekly digest goes out on the weekday and hour the operator picked, in
// the timezone they picked, covering the 7 days before it sends. The slot
// math below works in that timezone, daylight saving included, through the
// platform timezone database.
export type DigestSchedule = {
  frequency: string; sendWeekday: number; sendHour: number; timezone: string;
  sendDayOfMonth?: number; format?: string;
};

export function validTimezone(value: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function timezoneOffsetMs(at: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value || 0);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"),
    get("hour") % 24, get("minute"), get("second"));
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

// The UTC instant of a wall-clock date and hour in a timezone.
function wallTimeToUtc(year: number, month: number, day: number, hour: number, timezone: string) {
  const guess = Date.UTC(year, month - 1, day, hour);
  let utc = guess - timezoneOffsetMs(new Date(guess), timezone);
  utc = guess - timezoneOffsetMs(new Date(utc), timezone);
  return new Date(utc);
}

function zonedDateParts(at: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone, weekday: "short",
    year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(at);
  const get = (type: string) => parts.find((part) => part.type === type)?.value || "";
  const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return {
    year: Number(get("year")), month: Number(get("month")), day: Number(get("day")),
    weekday: weekdays.indexOf(get("weekday")),
  };
}

// Candidate send slots around now, oldest first. Weekly schedules only
// land on their weekday; daily schedules land every day at the hour.
function digestSlots(schedule: DigestSchedule, now: Date) {
  const timezone = validTimezone(schedule.timezone) ? schedule.timezone : "UTC";
  const today = zonedDateParts(now, timezone);
  const slots: Date[] = [];
  if (schedule.frequency === "monthly") {
    const wanted = Math.min(31, Math.max(1, schedule.sendDayOfMonth || 1));
    for (let delta = -2; delta <= 2; delta++) {
      const monthDate = new Date(Date.UTC(today.year, today.month - 1 + delta, 1));
      const year = monthDate.getUTCFullYear();
      const month = monthDate.getUTCMonth() + 1;
      const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
      slots.push(wallTimeToUtc(
        year, month, Math.min(wanted, lastDay), schedule.sendHour, timezone,
      ));
    }
    return slots.sort((a, b) => a.getTime() - b.getTime());
  }
  for (let delta = -9; delta <= 9; delta++) {
    const date = new Date(Date.UTC(today.year, today.month - 1, today.day + delta));
    const weekday = date.getUTCDay();
    if (schedule.frequency !== "daily" && weekday !== schedule.sendWeekday) continue;
    slots.push(wallTimeToUtc(
      date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(),
      schedule.sendHour, timezone,
    ));
  }
  return slots.sort((a, b) => a.getTime() - b.getTime());
}

export function nextDigestSend(schedule: DigestSchedule, now = new Date()) {
  return digestSlots(schedule, now).find((slot) => slot.getTime() > now.getTime()) ?? null;
}

export function lastDigestSlot(schedule: DigestSchedule, now = new Date()) {
  const past = digestSlots(schedule, now).filter((slot) => slot.getTime() <= now.getTime());
  return past[past.length - 1] ?? null;
}

export function presentReportSchedule(schedule: {
  id: string; name: string; frequency: string; channel: string; channelTarget: string;
  channelSecret: string | null; enabled: boolean; sendWeekday: number; sendHour: number;
  sendDayOfMonth?: number; format?: string;
  timezone: string; lastSentAt: Date | null; createdAt: Date;
}) {
  return {
    id: schedule.id, name: schedule.name, frequency: schedule.frequency,
    ...presentChannel(schedule), enabled: schedule.enabled,
    sendWeekday: schedule.sendWeekday, sendHour: schedule.sendHour,
    sendDayOfMonth: schedule.sendDayOfMonth ?? 1,
    format: schedule.format ?? "text",
    timezone: schedule.timezone,
    nextSendAt: schedule.enabled
      ? nextDigestSend(schedule)?.toISOString() ?? null : null,
    lastSentAt: schedule.lastSentAt?.toISOString() ?? null,
    createdAt: schedule.createdAt.toISOString(),
  };
}

export async function buildDigest(websiteId: string, days: number, locale: MailLocale = "en") {
  const website = await prisma.website.findFirst({
    where: { id: websiteId, deletedAt: null }, select: { name: true, domain: true, resetAt: true },
  });
  const end = new Date();
  const start = new Date(end.getTime() - days * 86400000);
  const prevStart = new Date(start.getTime() - days * 86400000);
  const [current, previous] = await Promise.all([
    siteTotals(websiteId, start, end),
    siteTotals(websiteId, prevStart, start),
  ]);
  const params = new URLSearchParams({
    startAt: String(start.getTime()), endAt: String(end.getTime()), limit: "10",
  });
  const range = parseRange(params);
  const topFor = async (type: string) => {
    const metricParams = new URLSearchParams(params);
    metricParams.set("type", type);
    return getMetrics(websiteId, range, metricParams, website?.resetAt);
  };
  const [pages, referrers, countries, revenueRows, goalRows] = await Promise.all([
    topFor("path"), topFor("referrer"), topFor("country"),
    prisma.revenue.groupBy({
      by: ["currency"],
      where: { websiteId, createdAt: { gte: start, lte: end } },
      _sum: { revenue: true }, _count: { _all: true },
    }),
    allGoalStats({ id: websiteId, resetAt: website?.resetAt ?? null }, params)
      .catch((error) => { console.error("Goal stats failed", error); return []; }),
  ]);
  const revenue = revenueRows
    .map((row) => ({
      currency: row.currency,
      total: Math.round((row._sum.revenue || 0) * 100) / 100,
      purchases: row._count._all,
    }))
    .filter((row) => row.total !== 0)
    .sort((a, b) => b.total - a.total);
  const goals = goalRows.map((goal) => ({
    name: goal.name, conversions: goal.conversions,
    conversionRate: goal.conversionRate,
    goalValue: goal.revenue.goalValue,
    currency: goal.revenue.currency,
    trackedRevenue: goal.revenue.tracked,
  }));
  const num = (value: number) => mailNumber(locale, value);
  const change = (value: number, prev: number) => prev
    ? `${value >= prev ? "+" : ""}${Math.round(((value - prev) / prev) * 1000) / 10}%`
    : mt(locale, "no previous data");
  const lines = [
    mt(locale, days === 1 ? "{0}, last {1} day" : "{0}, last {1} days",
      [website?.name || "Website", days]),
    mt(locale, "Visitors {0} ({1}), pageviews {2} ({3}), visits {4}, bounce rate {5}%.",
      [num(current.visitors), change(current.visitors, previous.visitors),
       num(current.pageviews), change(current.pageviews, previous.pageviews),
       num(current.visits), current.bounceRate]),
    pages.length ? mt(locale, "Top pages: {0}.",
      [pages.slice(0, 5).map((row) => `${row.x} (${num(row.y)})`).join(", ")])
      : mt(locale, "No pageviews in this period."),
    referrers.length ? mt(locale, "Top referrers: {0}.",
      [referrers.slice(0, 5).map((row) => `${row.x} (${num(row.y)})`).join(", ")]) : "",
    countries.length ? mt(locale, "Top countries: {0}.",
      [countries.slice(0, 5).map((row) => `${row.x} (${num(row.y)})`).join(", ")]) : "",
    goals.length ? mt(locale, "Goals: {0}.", [goals.map((goal) => goal.goalValue !== null
      ? mt(locale, "{0} {1} conversions ({2}% of visitors, value {3} {4})",
          [goal.name, num(goal.conversions), goal.conversionRate, goal.currency, num(goal.goalValue)])
      : mt(locale, "{0} {1} conversions ({2}% of visitors)",
          [goal.name, num(goal.conversions), goal.conversionRate])).join(", ")]) : "",
    (await anomalyNote(websiteId, locale)).note,
    revenue.length ? mt(locale, "Revenue: {0}.", [revenue.map((row) => mt(locale,
      row.purchases === 1 ? "{0} {1} from {2} purchase" : "{0} {1} from {2} purchases",
      [row.currency, num(row.total), num(row.purchases)])).join(", ")]) : "",
  ].filter(Boolean);
  const csvRows = [
    [mt(locale, "section"), mt(locale, "name"), mt(locale, "pageviews")],
    ...pages.map((row) => [mt(locale, "page"), row.x, row.y]),
    ...referrers.map((row) => [mt(locale, "referrer"), row.x, row.y]),
    ...countries.map((row) => [mt(locale, "country"), row.x, row.y]),
    ...goals.map((goal) => [mt(locale, "goal"), goal.name, goal.conversions]),
    ...revenue.map((row) => [mt(locale, "revenue"), row.currency, row.total]),
  ];
  const csv = csvRows.map((row) => row.map(csvCell).join(",")).join("\n") + "\n";
  return {
    summary: {
      days, websiteName: website?.name || null, websiteDomain: website?.domain || null, ...current, previous,
      topPages: pages, topReferrers: referrers, topCountries: countries,
      goals, revenue,
    },
    text: lines.join("\n"),
    csv,
  };
}

export function reportDays(frequency: string) {
  return frequency === "daily" ? 1 : frequency === "monthly" ? 30 : 7;
}

export async function buildMonthlyPdf(websiteId: string, days = 30, locale: MailLocale = "en") {
  const digest = await buildDigest(websiteId, days, locale);
  const summary = digest.summary as unknown as Record<string, unknown>;
  const rows = (value: unknown) => (Array.isArray(value) ? value : []) as Record<string, unknown>[];
  const siteName = String(summary.websiteName || "Website");
  const end = new Date();
  const start = new Date(end.getTime() - days * 86400000);
  const periodLabel = mt(locale, "{0} to {1} (last {2} days)",
    [start.toLocaleDateString(locale), end.toLocaleDateString(locale), days]);
  const pdf = await buildReportPdf({
    locale,
    siteName,
    siteDomain: summary.websiteDomain ? String(summary.websiteDomain) : null,
    title: mt(locale, "Monthly report"),
    periodLabel,
    generatedLabel: mt(locale, "Generated {0} by Pulse",
      [end.toLocaleDateString(locale)]),
    sections: [
      {
        heading: mt(locale, "Traffic"),
        lines: [
          mt(locale, "Visitors: {0}", [mailNumber(locale, Number(summary.visitors || 0))]),
          mt(locale, "Pageviews: {0}", [mailNumber(locale, Number(summary.pageviews || 0))]),
          mt(locale, "Visits: {0}", [mailNumber(locale, Number(summary.visits || 0))]),
          mt(locale, "Bounce rate: {0}%", [Number(summary.bounceRate || 0)]),
        ],
      },
      {
        heading: mt(locale, "Top pages"),
        lines: rows(summary.topPages).slice(0, 10)
          .map((row) => mt(locale, "{0} - {1} pageviews",
            [String(row.x), mailNumber(locale, Number(row.y))])),
      },
      {
        heading: mt(locale, "Top referrers"),
        lines: rows(summary.topReferrers).slice(0, 10)
          .map((row) => mt(locale, "{0} - {1} pageviews",
            [String(row.x), mailNumber(locale, Number(row.y))])),
      },
      {
        heading: mt(locale, "Top countries"),
        lines: rows(summary.topCountries).slice(0, 10)
          .map((row) => mt(locale, "{0} - {1} pageviews",
            [String(row.x), mailNumber(locale, Number(row.y))])),
      },
      {
        heading: mt(locale, "Goals"),
        lines: rows(summary.goals).map((goal) =>
          goal.goalValue !== null && goal.goalValue !== undefined
            ? mt(locale, "{0}: {1} conversions, value {2} {3}",
                [String(goal.name), mailNumber(locale, Number(goal.conversions)),
                 String(goal.currency), mailMoney(locale, Number(goal.goalValue))])
            : mt(locale, "{0}: {1} conversions",
                [String(goal.name), mailNumber(locale, Number(goal.conversions))])),
      },
      {
        heading: mt(locale, "Revenue"),
        lines: rows(summary.revenue).map((row) => mt(locale,
          "{0} {1} from {2} purchases",
          [String(row.currency), mailMoney(locale, Number(row.total)),
           mailNumber(locale, Number(row.purchases))])),
      },
    ].filter((section) => section.lines.length),
  });
  return { pdf, fileName: pdfFileName(siteName, end), digest, siteName, periodLabel };
}

export async function sendReportSchedule(schedule: {
  id: string; websiteId: string; name: string; frequency: string;
  channel: string; channelTarget: string; channelSecret: string | null;
  format?: string;
}) {
  const days = reportDays(schedule.frequency);
  const wantsPdf = schedule.format === "pdf" || schedule.frequency === "monthly";
  const locale = schedule.channel === "email"
    ? await localeForWebsite(schedule.websiteId) : "en";
  const monthly = wantsPdf ? await buildMonthlyPdf(schedule.websiteId, days, locale) : null;
  const digest = monthly ? monthly.digest : await buildDigest(schedule.websiteId, days, locale);
  const subject = schedule.frequency === "monthly"
    ? mt(locale, "{0} monthly report", [monthly?.siteName || "Website"])
    : mt(locale, "Pulse digest: {0}", [schedule.name]);
  const result = await deliver(schedule.channel, schedule.channelTarget, schedule.channelSecret,
    subject, digest.text, digest.csv,
    monthly && schedule.channel === "email"
      ? { fileName: monthly.fileName, content: monthly.pdf } : undefined);
  const log = await prisma.pulseReportLog.create({
    data: {
      scheduleId: schedule.id, websiteId: schedule.websiteId,
      summary: digest.summary as object, csv: digest.csv,
      delivered: result.delivered, channel: schedule.channel, deliveryStatus: result.status,
    },
  });
  await prisma.pulseReportSchedule.update({
    where: { id: schedule.id }, data: { lastSentAt: new Date() },
  });
  return { scheduleId: schedule.id, delivered: result.delivered, deliveryStatus: result.status, logId: log.id };
}

export async function sendDueReports() {
  const schedules = await prisma.pulseReportSchedule.findMany({
    where: { enabled: true, website: { deletedAt: null } },
  });
  const now = new Date();
  const due = schedules.filter((schedule) => {
    const slot = lastDigestSlot(schedule, now);
    if (!slot) return false;
    // Due when a slot has passed since the last send. A schedule that has
    // never sent waits for the first slot after it was created, so making
    // one does not fire an email straight away. Send now covers that.
    const since = schedule.lastSentAt ?? schedule.createdAt;
    return slot.getTime() > since.getTime();
  });
  const results = [];
  for (const schedule of due) {
    // Claim the slot before sending: only the run that moves lastSentAt
    // from its old value sends, so the scheduler and a cron trigger racing
    // each other cannot both deliver the same digest.
    const claimed = await prisma.pulseReportSchedule.updateMany({
      where: {
        id: schedule.id,
        lastSentAt: schedule.lastSentAt,
      },
      data: { lastSentAt: now },
    });
    if (claimed.count === 0) continue;
    results.push(await sendReportSchedule(schedule));
  }
  return { due: results.length, sent: results.filter((r) => r.delivered).length, results };
}

// Experiments: weighted variants, exposure events from the A/B script,
// conversions counted when the conversion event follows an exposure in
// the same session.
export type ExperimentVariant = { name: string; weight: number };

export function parseVariants(raw: unknown): ExperimentVariant[] {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 6) {
    throw badRequest("An experiment needs between 2 and 6 variants");
  }
  const seen = new Set<string>();
  const variants = raw.map((entry) => {
    const variant = (entry || {}) as Record<string, unknown>;
    const name = String(variant.name || "").trim().slice(0, 60);
    const weight = Number(variant.weight);
    if (!name) throw badRequest("Every variant needs a name");
    if (seen.has(name.toLowerCase())) throw badRequest("Variant names must be different");
    seen.add(name.toLowerCase());
    if (!Number.isFinite(weight) || weight <= 0 || weight > 1000) {
      throw badRequest("Variant weights must be positive numbers");
    }
    return { name, weight };
  });
  return variants;
}

function normalCdf(z: number) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const poly = t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const approx = 1 - Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI) * poly;
  return z >= 0 ? approx : 1 - approx;
}

export async function experimentResults(experiment: {
  id: string; websiteId: string; name: string; key: string; status: string;
  conversionEvent: string; variants: unknown; createdAt: Date; updatedAt: Date;
}) {
  const variants = parseVariants(experiment.variants);
  const exposures = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT e.session_id, e.created_at, d.string_value AS variant
     FROM website_event e
     JOIN event_data d ON d.website_event_id = e.id AND d.data_key = 'variant'
     JOIN event_data k ON k.website_event_id = e.id AND k.data_key = 'experiment' AND k.string_value = $2
     WHERE e.website_id = $1::uuid AND e.event_type = 2 AND e.event_name = 'experiment-exposure'
     ORDER BY e.created_at ASC LIMIT 200000`,
    experiment.websiteId, experiment.key,
  );
  const firstExposure = new Map<string, { variant: string; at: number }>();
  for (const row of exposures) {
    const sessionId = String(row.session_id);
    if (!firstExposure.has(sessionId)) {
      firstExposure.set(sessionId, {
        variant: String(row.variant), at: new Date(row.created_at as Date).getTime(),
      });
    }
  }
  const conversions = await prisma.websiteEvent.findMany({
    where: {
      websiteId: experiment.websiteId, eventType: 2, eventName: experiment.conversionEvent,
    },
    select: { sessionId: true, createdAt: true },
    orderBy: { createdAt: "asc" },
    take: 200000,
  });
  const converted = new Set<string>();
  for (const conversion of conversions) {
    const exposure = firstExposure.get(conversion.sessionId);
    if (exposure && conversion.createdAt.getTime() >= exposure.at) converted.add(conversion.sessionId);
  }
  const perVariant = variants.map((variant) => {
    const sessions = [...firstExposure.entries()].filter(([, e]) => e.variant === variant.name);
    const hits = sessions.filter(([sessionId]) => converted.has(sessionId)).length;
    return {
      name: variant.name, weight: variant.weight,
      exposures: sessions.length, conversions: hits,
      rate: sessions.length ? Math.round((hits / sessions.length) * 10000) / 100 : 0,
    };
  });
  const control = perVariant[0];
  const results = perVariant.map((variant, index) => {
    if (index === 0) return { ...variant, uplift: 0, pValue: null, significant: false, verdict: "control" };
    const enough = control.exposures >= 30 && variant.exposures >= 30;
    const uplift = control.rate
      ? Math.round(((variant.rate - control.rate) / control.rate) * 1000) / 10
      : variant.rate > 0 ? 100 : 0;
    let pValue: number | null = null;
    if (enough) {
      const p1 = control.conversions / control.exposures;
      const p2 = variant.conversions / variant.exposures;
      const pooled = (control.conversions + variant.conversions)
        / (control.exposures + variant.exposures);
      const se = Math.sqrt(pooled * (1 - pooled) * (1 / control.exposures + 1 / variant.exposures));
      const z = se ? (p2 - p1) / se : 0;
      pValue = Math.round((2 * (1 - normalCdf(Math.abs(z)))) * 10000) / 10000;
    }
    const significant = pValue !== null && pValue < 0.05;
    return {
      ...variant, uplift, pValue, significant,
      verdict: !enough ? "not-enough-data" : significant ? "significant" : "not-significant",
    };
  });
  return {
    id: experiment.id, name: experiment.name, key: experiment.key,
    status: experiment.status, conversionEvent: experiment.conversionEvent,
    variants: results,
    totalExposures: perVariant.reduce((sum, v) => sum + v.exposures, 0),
    createdAt: experiment.createdAt.toISOString(),
    updatedAt: experiment.updatedAt.toISOString(),
  };
}

// Ask Pulse: a question becomes a structured plan from a fixed allow-list,
// and only that plan runs. The plan is returned with the answer so the
// reading can be checked. Questions outside the list are refused with
// the capability list instead of a guess.
export const ASK_CAPABILITIES = [
  "Totals: how many visitors, pageviews or visits in a period",
  "Rankings: top pages, referrers, countries, browsers, devices, operating systems or events",
  "Bounce rate for a period",
  "Revenue total and transactions for a period",
  "Periods: today, yesterday, last 7 days, last 30 days, last 90 days, this week, this month",
  "One filter: visitors from a country, or pageviews on one page path",
];

export const ASK_EXAMPLES = [
  "How many visitors in the last 30 days?",
  "Top pages last 7 days",
  "Top referrers this month",
  "Which countries visited in the last 90 days?",
  "Bounce rate last 30 days",
  "Revenue last 30 days",
  "Visitors from India last 30 days",
  "Top events last 7 days",
];

const COUNTRY_NAMES: Record<string, string> = {
  india: "IN", "united states": "US", usa: "US", america: "US",
  "united kingdom": "GB", uk: "GB", britain: "GB", germany: "DE",
  canada: "CA", australia: "AU", france: "FR", brazil: "BR",
  japan: "JP", netherlands: "NL",
};

function askPeriod(question: string) {
  const q = question.toLowerCase();
  const end = new Date();
  if (q.includes("yesterday")) {
    const start = new Date(end); start.setHours(0, 0, 0, 0);
    const prevStart = new Date(start.getTime() - 86400000);
    return { label: "yesterday", start: prevStart, end: start };
  }
  if (q.includes("today")) {
    const start = new Date(end); start.setHours(0, 0, 0, 0);
    return { label: "today", start, end };
  }
  if (q.includes("this week")) {
    const start = new Date(end);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    return { label: "this week", start, end };
  }
  if (q.includes("this month")) {
    const start = new Date(end.getFullYear(), end.getMonth(), 1);
    return { label: "this month", start, end };
  }
  const match = q.match(/last\s+(\d{1,3})\s+days?/);
  const days = match ? Math.min(365, Math.max(1, Number(match[1]))) : 30;
  return {
    label: `last ${days} days`,
    start: new Date(end.getTime() - days * 86400000), end,
  };
}

export async function askQuestion(
  website: { id: string; name: string; resetAt: Date | null }, question: string,
) {
  const q = question.trim().toLowerCase();
  const period = askPeriod(q);
  const params = new URLSearchParams({
    startAt: String(period.start.getTime()), endAt: String(period.end.getTime()),
  });
  const plan: Record<string, unknown> = { period: period.label };
  const refuse = () => ({
    supported: false,
    question,
    message: "I cannot answer that from the supported question shapes yet. Try one of these:",
    capabilities: ASK_CAPABILITIES,
    examples: ASK_EXAMPLES,
  });
  if (!q || q.length > 300) return refuse();

  const countryMatch = Object.keys(COUNTRY_NAMES).find((name) =>
    new RegExp(`from\\s+${name}\\b`).test(q));
  if (countryMatch) params.set("country", COUNTRY_NAMES[countryMatch]);
  const pathMatch = q.match(/(?:on|for)\s+(\/[a-z0-9\-_/]*)/);
  if (pathMatch && !q.includes("top")) params.set("path", pathMatch[1]);
  if (countryMatch) plan.filter = { country: COUNTRY_NAMES[countryMatch] };
  if (pathMatch && !q.includes("top")) plan.filter = { path: pathMatch[1] };

  const dimensions: [RegExp, string, string][] = [
    [/\b(pages?|paths?|urls?)\b/, "path", "pages"],
    [/\b(referrers?|sources?|referrals?)\b/, "referrer", "referrers"],
    [/\b(countries|country)\b/, "country", "countries"],
    [/\bbrowsers?\b/, "browser", "browsers"],
    [/\b(devices?|mobile|desktop)\b/, "device", "devices"],
    [/\b(operating systems?|os)\b/, "os", "operating systems"],
    [/\bevents?\b/, "event", "events"],
    [/\bcampaigns?\b/, "utmCampaign", "campaigns"],
  ];
  const wantsRanking = /\b(top|best|most|which|rank|list|popular)\b/.test(q);
  const dimension = dimensions.find(([pattern]) => pattern.test(q));

  if (/\brevenue|sales|earnings\b/.test(q)) {
    plan.metric = "revenue";
    const setting = await prisma.pulseSiteSetting.findUnique({ where: { websiteId: website.id } });
    const revenueParams = new URLSearchParams(params);
    revenueParams.set("currency", setting?.revenueCurrency || "USD");
    const stats = await revenueStats({ id: website.id, resetAt: website.resetAt }, revenueParams);
    return {
      supported: true, question, plan,
      answer: `Revenue was ${stats.total.value.toLocaleString()} ${stats.currency} from ${stats.transactions.value.toLocaleString()} transactions in the ${period.label}.`,
      rows: [
        { label: `Revenue (${stats.currency})`, value: stats.total.value },
        { label: "Transactions", value: stats.transactions.value },
        { label: "Customers", value: stats.customers.value },
      ],
    };
  }

  if (wantsRanking && dimension) {
    plan.metric = "pageviews";
    plan.dimension = dimension[1];
    plan.limit = 10;
    const metricParams = new URLSearchParams(params);
    metricParams.set("type", dimension[1]);
    metricParams.set("limit", "10");
    const rows = await getMetrics(website.id, parseRange(params), metricParams, website.resetAt);
    return {
      supported: true, question, plan,
      answer: rows.length
        ? `Top ${dimension[2]} in the ${period.label}, led by ${rows[0].x} with ${rows[0].y.toLocaleString()}.`
        : `No data for ${dimension[2]} in the ${period.label}.`,
      rows: rows.map((row) => ({ label: row.x, value: row.y })),
    };
  }

  if (/\bbounce\b/.test(q)) {
    plan.metric = "bounceRate";
    const stats = await getStats(website.id, parseRange(params), params, website.resetAt);
    const rate = stats.visits.value
      ? Math.round((stats.bounces.value / stats.visits.value) * 100) : 0;
    return {
      supported: true, question, plan,
      answer: `Bounce rate was ${rate}% in the ${period.label} (${stats.bounces.value.toLocaleString()} of ${stats.visits.value.toLocaleString()} visits saw one page).`,
      rows: [
        { label: "Bounce rate %", value: rate },
        { label: "Bounced visits", value: stats.bounces.value },
        { label: "Visits", value: stats.visits.value },
      ],
    };
  }

  const totals: [RegExp, "visitors" | "pageviews" | "visits", string][] = [
    [/\bvisitors?\b/, "visitors", "visitors"],
    [/\b(pageviews?|page views?|views?)\b/, "pageviews", "pageviews"],
    [/\b(visits?|sessions?)\b/, "visits", "visits"],
  ];
  const total = totals.find(([pattern]) => pattern.test(q));
  if (total && (/\b(how many|total|number|count|much|today|yesterday|last|this)\b/.test(q)
    || countryMatch || pathMatch)) {
    plan.metric = total[1];
    const stats = await getStats(website.id, parseRange(params), params, website.resetAt);
    const value = stats[total[1]].value;
    const filterText = countryMatch
      ? ` from ${countryMatch}` : pathMatch ? ` on ${pathMatch[1]}` : "";
    return {
      supported: true, question, plan,
      answer: `${value.toLocaleString()} ${total[2]}${filterText} in the ${period.label}.`,
      rows: [
        { label: total[2], value },
        { label: "Previous period", value: stats[total[1]].prev },
      ],
    };
  }

  return refuse();
}

export async function liveEvents(websiteId: string, query: URLSearchParams) {
  const limit = Math.min(200, Math.max(1, Number(query.get("limit") || 60) || 60));
  const search = (query.get("search") || "").trim().toLowerCase();
  const type = query.get("type") || "";
  const events = await prisma.websiteEvent.findMany({
    where: {
      websiteId,
      eventType: type === "pageview" ? 1
        : type === "event" ? 2
        : type === "performance" ? 5
        : { in: [1, 2] },
      ...(search ? {
        OR: [
          { eventName: { contains: search, mode: "insensitive" } },
          { urlPath: { contains: search, mode: "insensitive" } },
        ],
      } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: limit,
    include: {
      session: { select: { browser: true, os: true, device: true, country: true, distinctId: true } },
      data: { select: { dataKey: true, stringValue: true, numberValue: true, dateValue: true } },
    },
  });
  return events.map((event) => ({
    id: event.id,
    type: event.eventType === 1 ? "pageview" : event.eventType === 2 ? "event"
      : event.eventType === 5 ? "performance" : `type-${event.eventType}`,
    eventName: event.eventName,
    urlPath: event.urlPath,
    pageTitle: event.pageTitle,
    referrerDomain: event.referrerDomain,
    sessionId: event.sessionId,
    visitId: event.visitId,
    browser: event.session?.browser ?? null,
    os: event.session?.os ?? null,
    device: event.session?.device ?? null,
    country: event.session?.country ?? null,
    distinctId: event.session?.distinctId ?? null,
    properties: Object.fromEntries(event.data.map((row) => [
      row.dataKey,
      row.numberValue ?? row.stringValue ?? (row.dateValue ? row.dateValue.toISOString() : null),
    ])),
    createdAt: event.createdAt.toISOString(),
  }));
}

export async function insights(website: { id: string; resetAt: Date | null }, query: URLSearchParams) {
  const days = periodDays(query, 30);
  const end = new Date();
  const start = new Date(end.getTime() - days * 86400000);
  const prevStart = new Date(start.getTime() - days * 86400000);
  const [current, previous] = await Promise.all([
    siteTotals(website.id, start, end),
    siteTotals(website.id, prevStart, start),
  ]);
  const pct = (value: number, prev: number) => prev
    ? Math.round(((value - prev) / prev) * 1000) / 10 : value > 0 ? 100 : 0;
  const cards: { kind: string; title: string; detail: string; tone: string }[] = [];
  const visitorChange = pct(current.visitors, previous.visitors);
  cards.push({
    kind: "traffic",
    title: `Visitors ${visitorChange >= 0 ? "up" : "down"} ${Math.abs(visitorChange)}%`,
    detail: `${current.visitors.toLocaleString()} visitors in the last ${days} days against ${previous.visitors.toLocaleString()} in the ${days} days before. Pageviews moved ${pct(current.pageviews, previous.pageviews)}%.`,
    tone: visitorChange >= 0 ? "good" : "warn",
  });
  cards.push({
    kind: "bounce",
    title: `Bounce rate ${current.bounceRate}%`,
    detail: `${current.bounces.toLocaleString()} of ${current.visits.toLocaleString()} visits saw a single page. The previous period sat at ${previous.bounceRate}%.`,
    tone: current.bounceRate <= previous.bounceRate ? "good" : "warn",
  });

  const rowsFor = async (type: string, from: Date, to: Date) => {
    const params = new URLSearchParams({
      startAt: String(from.getTime()), endAt: String(to.getTime()),
      type, limit: "50",
    });
    return getMetrics(website.id, parseRange(params), params, website.resetAt);
  };
  const movers = async (type: string, label: string) => {
    const [nowRows, prevRows] = await Promise.all([
      rowsFor(type, start, end), rowsFor(type, prevStart, start),
    ]);
    const prevByName = new Map(prevRows.map((row) => [row.x, row.y]));
    const deltas = nowRows
      .map((row) => ({ name: row.x, now: row.y, before: prevByName.get(row.x) || 0, delta: row.y - (prevByName.get(row.x) || 0) }))
      .filter((row) => row.name !== "(none)"
        && !SPAM_REFERRERS.some((domain) => row.name.toLowerCase().includes(domain)));
    const gainer = [...deltas].sort((a, b) => b.delta - a.delta)[0];
    const loser = [...deltas].sort((a, b) => a.delta - b.delta)[0];
    if (gainer && gainer.delta > 0) {
      cards.push({
        kind: `${type}-gainer`,
        title: `${label} gaining: ${gainer.name}`,
        detail: `${gainer.now.toLocaleString()} pageviews, up ${gainer.delta.toLocaleString()} on the previous ${days} days.`,
        tone: "good",
      });
    }
    if (loser && loser.delta < 0) {
      cards.push({
        kind: `${type}-loser`,
        title: `${label} slipping: ${loser.name}`,
        detail: `${loser.now.toLocaleString()} pageviews, down ${Math.abs(loser.delta).toLocaleString()} on the previous ${days} days.`,
        tone: "warn",
      });
    }
  };
  await movers("path", "Page");
  await movers("referrer", "Referrer");

  const [devicesNow, devicesBefore] = await Promise.all([
    rowsFor("device", start, end), rowsFor("device", prevStart, start),
  ]);
  const share = (rows: { x: string; y: number }[], name: string) => {
    const total = rows.reduce((sum, row) => sum + row.y, 0) || 1;
    return Math.round(((rows.find((row) => row.x === name)?.y || 0) / total) * 100);
  };
  const mobileNow = share(devicesNow, "mobile");
  const mobileBefore = share(devicesBefore, "mobile");
  if (mobileNow !== mobileBefore) {
    cards.push({
      kind: "device",
      title: `Mobile share ${mobileNow}%`,
      detail: `Mobile pageviews were ${mobileBefore}% of the total in the previous period and are ${mobileNow}% now.`,
      tone: "neutral",
    });
  }

  const annotations = await prisma.annotation.findMany({
    where: { websiteId: website.id, date: { gte: start, lte: end } },
    orderBy: { date: "desc" }, take: 3,
  });
  for (const annotation of annotations) {
    cards.push({
      kind: "annotation",
      title: annotation.note,
      detail: `Marked on ${annotation.date.toLocaleDateString()}. Compare traffic either side of that date on the overview chart.`,
      tone: "neutral",
    });
  }
  if (!current.pageviews) {
    cards.push({
      kind: "empty",
      title: "No traffic in this period",
      detail: "Insights need pageviews. Check the tracking snippet, or widen the period.",
      tone: "warn",
    });
  }
  return { days, current, previous, cards };
}

const SPAM_REFERRERS = [
  "semalt.com", "buttons-for-website.com", "best-seo-offer.com",
  "social-buttons.com", "sharebutton.net", "free-share-buttons.com",
  "get-free-traffic-now.com", "trafficmonetize.org", "darodar.com",
];

export async function dataQuality(website: { id: string; resetAt: Date | null }, query: URLSearchParams) {
  const days = periodDays(query, 30);
  const end = new Date();
  const start = new Date(end.getTime() - days * 86400000);
  const broken = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT url_path, referrer_domain, COUNT(*)::bigint AS views,
            COUNT(DISTINCT session_id)::bigint AS visitors
     FROM website_event
     WHERE website_id = $1::uuid AND event_type = 1
       AND created_at >= $2 AND created_at <= $3
       AND (status_code >= 400 OR url_path ILIKE '%404%' OR url_path ILIKE '%not-found%'
            OR page_title ILIKE '%not found%' OR page_title ILIKE '%404%')
     GROUP BY url_path, referrer_domain ORDER BY views DESC LIMIT 30`,
    website.id, start, end,
  );
  const params = new URLSearchParams({
    startAt: String(start.getTime()), endAt: String(end.getTime()),
    type: "path", limit: "100",
  });
  // Bounce-heavy means the visit landed here and saw nothing else, so
  // group by the first pageview of each visit, not by every page seen.
  const landingRows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `WITH visits AS (
       SELECT visit_id,
              (ARRAY_AGG(url_path ORDER BY created_at))[1] AS landing,
              COUNT(*) AS pageviews
       FROM website_event
       WHERE website_id = $1::uuid AND event_type = 1
         AND created_at >= $2 AND created_at <= $3
       GROUP BY visit_id
     )
     SELECT landing AS x, SUM(pageviews)::bigint AS y,
            COUNT(*)::bigint AS visits,
            COUNT(*) FILTER (WHERE pageviews = 1)::bigint AS bounces
     FROM visits GROUP BY landing`,
    website.id, start, end,
  );
  const bounceHeavy = landingRows
    .map((row) => {
      const visits = Number(row.visits);
      return {
        x: String(row.x || "(none)"), y: Number(row.y), visits,
        bounceRate: visits ? Math.round((Number(row.bounces) / visits) * 100) : 0,
      };
    })
    .filter((row) => row.visits >= 5 && row.bounceRate >= 80)
    .sort((a, b) => b.visits - a.visits)
    .slice(0, 15);
  const referrerParams = new URLSearchParams(params);
  referrerParams.set("type", "referrer");
  const referrers = await getMetrics(website.id, parseRange(params), referrerParams, website.resetAt);
  const spam = referrers.filter((row) =>
    SPAM_REFERRERS.some((domain) => row.x.toLowerCase().includes(domain)));
  const missingTitle = await prisma.websiteEvent.count({
    where: {
      websiteId: website.id, eventType: 1,
      createdAt: { gte: start, lte: end },
      OR: [{ pageTitle: null }, { pageTitle: "" }],
    },
  });
  const totals = await siteTotals(website.id, start, end);
  return {
    days,
    brokenPages: broken.map((row) => ({
      path: String(row.url_path || "(none)"),
      referrer: row.referrer_domain ? String(row.referrer_domain) : null,
      views: Number(row.views), visitors: Number(row.visitors),
    })),
    bounceHeavy,
    spamReferrers: spam.map((row) => ({ referrer: row.x, views: row.y })),
    checks: [
      {
        label: "Pageviews with no page title",
        value: missingTitle,
        detail: missingTitle
          ? "These pages send no title, so title breakdowns undercount them."
          : "Every pageview in this period carried a title.",
      },
      {
        label: "Likely broken pages",
        value: broken.length,
        detail: broken.length
          ? "Paths or titles that look like a not-found page, with where visitors came from."
          : "Nothing that looks like a not-found page in this period.",
      },
      {
        label: "Spam referrers",
        value: spam.length,
        detail: spam.length
          ? "Known referral-spam domains appear in this period."
          : "No known referral-spam domains in this period.",
      },
      {
        label: "Pageviews checked",
        value: totals.pageviews,
        detail: `Across the last ${days} days.`,
      },
    ],
  };
}

export async function vitalsReport(website: { id: string; resetAt: Date | null }, query: URLSearchParams) {
  const days = periodDays(query, 30);
  const end = new Date();
  const start = new Date(end.getTime() - days * 86400000);
  const params = new URLSearchParams({
    startAt: String(start.getTime()), endAt: String(end.getTime()),
  });
  const summary = await performanceStats({ id: website.id, resetAt: website.resetAt }, params);
  const botClause = (await filterBotsFor(website.id))
    ? "AND s.is_bot = false" : "";
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT url_path, COUNT(*)::bigint AS samples,
            COALESCE(AVG(lcp), 0)::float AS lcp_avg,
            COALESCE(percentile_cont(0.75) WITHIN GROUP (ORDER BY lcp), 0)::float AS lcp_p75,
            COALESCE(AVG(inp), 0)::float AS inp_avg,
            COALESCE(percentile_cont(0.75) WITHIN GROUP (ORDER BY inp), 0)::float AS inp_p75,
            COALESCE(AVG(cls), 0)::float AS cls_avg,
            COALESCE(percentile_cont(0.75) WITHIN GROUP (ORDER BY cls), 0)::float AS cls_p75,
            COALESCE(AVG(fcp), 0)::float AS fcp_avg,
            COALESCE(percentile_cont(0.75) WITHIN GROUP (ORDER BY fcp), 0)::float AS fcp_p75,
            COALESCE(AVG(ttfb), 0)::float AS ttfb_avg,
            COALESCE(percentile_cont(0.75) WITHIN GROUP (ORDER BY ttfb), 0)::float AS ttfb_p75
     FROM website_event e JOIN session s ON s.id = e.session_id
     WHERE e.website_id = $1::uuid AND e.event_type = 5
       AND e.created_at >= $2 AND e.created_at <= $3 AND e.url_path IS NOT NULL
       ${botClause}
     GROUP BY e.url_path ORDER BY samples DESC LIMIT 50`,
    website.id, start, end,
  );
  const minSamples = [1, 5, 10, 25].includes(Number(query.get("minSamples")))
    ? Number(query.get("minSamples")) : 5;
  const slowRows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT url_path, COUNT(lcp)::bigint AS samples,
            COALESCE(percentile_cont(0.5) WITHIN GROUP (ORDER BY lcp), 0)::float AS lcp_p50,
            COALESCE(percentile_cont(0.75) WITHIN GROUP (ORDER BY lcp), 0)::float AS lcp_p75,
            COALESCE(percentile_cont(0.95) WITHIN GROUP (ORDER BY lcp), 0)::float AS lcp_p95,
            COALESCE(AVG(lcp), 0)::float AS lcp_avg,
            COALESCE(percentile_cont(0.75) WITHIN GROUP (ORDER BY inp), 0)::float AS inp_p75,
            COALESCE(percentile_cont(0.75) WITHIN GROUP (ORDER BY cls), 0)::float AS cls_p75,
            COALESCE(percentile_cont(0.75) WITHIN GROUP (ORDER BY ttfb), 0)::float AS ttfb_p75
     FROM website_event e JOIN session s ON s.id = e.session_id
     WHERE e.website_id = $1::uuid AND e.event_type = 5 AND e.lcp IS NOT NULL
       AND e.created_at >= $2 AND e.created_at <= $3 AND e.url_path IS NOT NULL
       ${botClause}
     GROUP BY e.url_path HAVING COUNT(e.lcp) >= $4
     ORDER BY lcp_p75 DESC LIMIT 50`,
    website.id, start, end, minSamples,
  );
  const round = (value: unknown, places = 0) => {
    const factor = 10 ** places;
    return Math.round(Number(value || 0) * factor) / factor;
  };
  return {
    days,
    minSamples,
    summary: summary.vitals,
    slowPages: slowRows.map((row, index) => ({
      rank: index + 1,
      path: String(row.url_path),
      samples: Number(row.samples),
      lcpP50: round(row.lcp_p50), lcpP75: round(row.lcp_p75),
      lcpP95: round(row.lcp_p95), lcpAverage: round(row.lcp_avg),
      inpP75: round(row.inp_p75), clsP75: round(row.cls_p75, 3),
      ttfbP75: round(row.ttfb_p75),
      rating: Number(row.lcp_p75) <= 2500 ? "good"
        : Number(row.lcp_p75) <= 4000 ? "needs-work" : "poor",
    })),
    pages: rows.map((row) => ({
      path: String(row.url_path),
      samples: Number(row.samples),
      lcp: { average: round(row.lcp_avg), p75: round(row.lcp_p75) },
      inp: { average: round(row.inp_avg), p75: round(row.inp_p75) },
      cls: { average: round(row.cls_avg, 3), p75: round(row.cls_p75, 3) },
      fcp: { average: round(row.fcp_avg), p75: round(row.fcp_p75) },
      ttfb: { average: round(row.ttfb_avg), p75: round(row.ttfb_p75) },
    })),
  };
}

export async function revenueReport(website: { id: string; resetAt: Date | null }, query: URLSearchParams) {
  const days = periodDays(query, 30);
  const end = new Date();
  const start = new Date(end.getTime() - days * 86400000);
  const setting = await prisma.pulseSiteSetting.upsert({
    where: { websiteId: website.id }, create: { websiteId: website.id }, update: {},
  });
  const currency = (query.get("currency") || setting.revenueCurrency || "USD").toUpperCase();
  const params = new URLSearchParams({
    startAt: String(start.getTime()), endAt: String(end.getTime()), currency,
  });
  const ref = { id: website.id, resetAt: website.resetAt };
  const [stats, chart] = await Promise.all([revenueStats(ref, params), revenueChart(ref, params)]);
  const byType = async (type: string) => {
    const metricParams = new URLSearchParams(params);
    metricParams.set("type", type);
    return revenueMetrics(ref, metricParams);
  };
  const [byPage, byReferrer, byEvent] = await Promise.all([
    byType("path"), byType("referrer"), byType("event"),
  ]);
  return {
    days, currency, siteCurrency: setting.revenueCurrency,
    currencies: stats.currencies.length ? stats.currencies : [currency],
    total: stats.total, transactions: stats.transactions,
    customers: stats.customers, visitors: stats.visitors,
    averageOrderValue: stats.averageOrderValue,
    revenuePerVisitor: stats.revenuePerVisitor,
    chart, byPage, byReferrer, byEvent,
  };
}


// Downtime in a window, from incidents clipped to that window. An open
// incident counts up to now.
export function downtimeMinutes(
  incidents: { startedAt: Date; endedAt: Date | null }[],
  sinceMs: number, nowMs = Date.now(),
) {
  let total = 0;
  for (const incident of incidents) {
    const from = Math.max(incident.startedAt.getTime(), sinceMs);
    const to = Math.min(incident.endedAt?.getTime() ?? nowMs, nowMs);
    if (to > from) total += to - from;
  }
  return Math.round(total / 60000);
}

// Uptime: one monitor per website. A probe follows up to three redirects,
// re-checking each hop against the same address guard.
export async function uptimeState(websiteId: string) {
  const monitor = await prisma.pulseUptimeMonitor.findUnique({ where: { websiteId } });
  if (!monitor) {
    return {
      monitor: null, state: "not-monitored", uptime24h: null, uptime30d: null,
      downtime24hMinutes: 0, downtime30dMinutes: 0, currentDownSince: null,
      checks: [], incidents: [],
    };
  }
  const now = Date.now();
  const [checks, incidents] = await Promise.all([
    prisma.pulseUptimeCheck.findMany({
      where: { websiteId, createdAt: { gte: new Date(now - 30 * 86400000) } },
      orderBy: { createdAt: "desc" }, take: 200,
    }),
    prisma.pulseUptimeIncident.findMany({
      where: { websiteId }, orderBy: { startedAt: "desc" }, take: 20,
    }),
  ]);
  const uptimeFor = (since: number) => {
    const rows = checks.filter((check) => check.createdAt.getTime() >= since);
    return rows.length
      ? Math.round((rows.filter((check) => check.up).length / rows.length) * 1000) / 10
      : null;
  };
  const latest = checks[0] || null;
  return {
    monitor: {
      id: monitor.id, enabled: monitor.enabled, url: monitor.url,
      intervalMinutes: monitor.intervalMinutes,
      notifyWebhookUrl: monitor.notifyWebhookUrl,
      lastCheckedAt: monitor.lastCheckedAt?.toISOString() ?? null,
    },
    state: latest ? (latest.up ? "up" : "down") : "no-checks-yet",
    uptime24h: uptimeFor(now - 86400000),
    uptime30d: uptimeFor(now - 30 * 86400000),
    downtime24hMinutes: downtimeMinutes(incidents, now - 86400000, now),
    downtime30dMinutes: downtimeMinutes(incidents, now - 30 * 86400000, now),
    currentDownSince: incidents.find((incident) => !incident.endedAt)
      ?.startedAt.toISOString() ?? null,
    checks: checks.slice(0, 40).map((check) => ({
      id: check.id, up: check.up, status: check.status,
      responseMs: check.responseMs, error: check.error,
      createdAt: check.createdAt.toISOString(),
    })),
    incidents: incidents.map((incident) => ({
      id: incident.id, startedAt: incident.startedAt.toISOString(),
      endedAt: incident.endedAt?.toISOString() ?? null, notified: incident.notified,
      durationMinutes: downtimeMinutes([incident], 0, now),
    })),
  };
}

export async function probeMonitor(monitor: {
  id: string; websiteId: string; url: string; notifyWebhookUrl: string | null;
}) {
  const started = Date.now();
  let up = false;
  let status: number | null = null;
  let error: string | null = null;
  try {
    let current = monitor.url;
    for (let hop = 0; hop <= 3; hop++) {
      const checked = await assertPublicUrl(current);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      let res: Response;
      try {
        res = await fetch(checked, {
          method: "GET", redirect: "manual", signal: controller.signal,
          headers: { "user-agent": "Pulse uptime check" },
        });
      } finally { clearTimeout(timer); }
      status = res.status;
      const location = res.headers.get("location");
      // The body is not needed. Cancel it instead of reading a page of
      // unknown size into memory.
      await res.body?.cancel().catch(() => undefined);
      if (status >= 300 && status < 400 && location && hop < 3) {
        current = new URL(location, checked).toString();
        continue;
      }
      up = status >= 200 && status < 400;
      if (!up) error = `HTTP ${status}`;
      break;
    }
  } catch (caught) {
    error = caught instanceof Error ? caught.message.slice(0, 200) : "Probe failed";
  }
  const responseMs = Date.now() - started;
  const check = await prisma.pulseUptimeCheck.create({
    data: { monitorId: monitor.id, websiteId: monitor.websiteId, up, status, responseMs, error },
  });
  await prisma.pulseUptimeMonitor.update({
    where: { id: monitor.id }, data: { lastCheckedAt: new Date() },
  });
  const open = await prisma.pulseUptimeIncident.findFirst({
    where: { monitorId: monitor.id, endedAt: null }, orderBy: { startedAt: "desc" },
  });
  const website = await prisma.website.findFirst({
    where: { id: monitor.websiteId }, select: { name: true },
  });
  if (!up && !open) {
    const incident = await prisma.pulseUptimeIncident.create({
      data: { monitorId: monitor.id, websiteId: monitor.websiteId, startedAt: new Date() },
    });
    if (monitor.notifyWebhookUrl) {
      const result = await deliver("webhook", monitor.notifyWebhookUrl, null,
        `Pulse uptime: ${website?.name || "Website"} is down`,
        `${monitor.url} did not answer as expected (${error || `HTTP ${status}`}).`);
      await prisma.pulseUptimeIncident.update({
        where: { id: incident.id }, data: { notified: result.delivered },
      });
    }
  } else if (up && open) {
    await prisma.pulseUptimeIncident.update({
      where: { id: open.id }, data: { endedAt: new Date() },
    });
    if (monitor.notifyWebhookUrl) {
      await deliver("webhook", monitor.notifyWebhookUrl, null,
        `Pulse uptime: ${website?.name || "Website"} is back`,
        `${monitor.url} answered HTTP ${status} in ${responseMs} ms.`);
    }
  }
  return { checkId: check.id, up, status, responseMs, error };
}

export async function probeDueMonitors(force = false) {
  const monitors = await prisma.pulseUptimeMonitor.findMany({
    where: { enabled: true, website: { deletedAt: null } },
  });
  const now = Date.now();
  const due = monitors.filter((monitor) => force || !monitor.lastCheckedAt
    || now - monitor.lastCheckedAt.getTime() >= monitor.intervalMinutes * 60000);
  const results = [];
  for (const monitor of due) results.push(await probeMonitor(monitor));
  return { due: due.length, up: results.filter((r) => r.up).length, results };
}

// Event webhooks: accepted pageviews and events are forwarded as they
// arrive, signed when a secret is set, with every attempt logged.
export async function forwardEvent(input: {
  websiteId: string; eventType: number; eventName: string | null;
  urlPath: string | null; hostname: string | null; sessionId: string;
  data: Record<string, unknown>;
}) {
  const config = await prisma.pulseWebhookConfig.findUnique({
    where: { websiteId: input.websiteId },
  });
  if (!config?.enabled) return;
  const kinds = config.events.split(",").map((entry) => entry.trim());
  const kind = input.eventType === 1 ? "pageview" : input.eventType === 2 ? "event" : null;
  if (!kind || !kinds.includes(kind)) return;
  const payload = {
    websiteId: input.websiteId, type: kind, eventName: input.eventName,
    urlPath: input.urlPath, hostname: input.hostname,
    sessionId: input.sessionId, data: input.data,
    createdAt: new Date().toISOString(),
  };
  const body = JSON.stringify(payload);
  let ok = false;
  let status: number | null = null;
  let error: string | null = null;
  try {
    const checked = await assertPublicUrl(config.url);
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (config.secret) {
      headers["x-pulse-signature"] = `sha256=${createHmac("sha256", config.secret).update(body).digest("hex")}`;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const res = await fetch(checked, {
        method: "POST", headers, body, redirect: "manual", signal: controller.signal,
      });
      status = res.status;
      ok = status >= 200 && status < 300;
      await res.body?.cancel().catch(() => undefined);
    } finally { clearTimeout(timer); }
  } catch (caught) {
    error = caught instanceof Error ? caught.message.slice(0, 200) : "Forwarding failed";
  }
  await prisma.pulseWebhookDelivery.create({
    data: {
      websiteId: input.websiteId, eventType: input.eventType,
      eventName: input.eventName, urlPath: input.urlPath, ok, status, error,
    },
  }).catch((error) => console.error("Webhook delivery log write failed", error));
}

export async function webhookState(websiteId: string) {
  const [config, setting, deliveries] = await Promise.all([
    prisma.pulseWebhookConfig.findUnique({ where: { websiteId } }),
    prisma.pulseSiteSetting.upsert({
      where: { websiteId }, create: { websiteId }, update: {},
    }),
    prisma.pulseWebhookDelivery.findMany({
      where: { websiteId }, orderBy: { createdAt: "desc" }, take: 40,
    }),
  ]);
  return {
    badge: {
      enabled: setting.badgeEnabled,
      token: setting.badgeToken,
      revenueCurrency: setting.revenueCurrency,
    },
    webhook: config ? {
      url: config.url, events: config.events.split(",").map((e) => e.trim()).filter(Boolean),
      secret: maskSecret(config.secret), hasSecret: Boolean(config.secret),
      enabled: config.enabled,
    } : null,
    deliveries: deliveries.map((row) => ({
      id: row.id, eventType: row.eventType, eventName: row.eventName,
      urlPath: row.urlPath, ok: row.ok, status: row.status, error: row.error,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

// Global mail settings. The password is masked on read and a masked value
// sent back unchanged keeps the stored one.
export async function mailSettings() {
  const row = await prisma.pulseSettings.upsert({
    where: { id: 1 }, create: { id: 1 }, update: {},
  });
  return {
    smtpHost: row.smtpHost, smtpPort: row.smtpPort, smtpSecure: row.smtpSecure,
    smtpUser: row.smtpUser, smtpPassword: maskSecret(row.smtpPassword),
    hasPassword: Boolean(row.smtpPassword),
    fromName: row.fromName, fromEmail: row.fromEmail,
    configured: Boolean(row.smtpHost && row.fromEmail),
  };
}

// Scheduler: four jobs, each guarded by a database lease so two instances
// do not run the same job at once. The loop starts with the server and
// checks every minute which jobs are due.
export const SCHEDULER_JOBS = ["alerts", "reports", "uptime", "retention"] as const;
export type SchedulerJob = typeof SCHEDULER_JOBS[number];

async function schedulerConfig() {
  return prisma.pulseSchedulerConfig.upsert({
    where: { id: 1 }, create: { id: 1 }, update: {},
  });
}

function intervalFor(config: {
  alertsIntervalMinutes: number; reportsIntervalMinutes: number;
  uptimeIntervalMinutes: number; retentionIntervalMinutes: number;
}, job: SchedulerJob) {
  return job === "alerts" ? config.alertsIntervalMinutes
    : job === "reports" ? config.reportsIntervalMinutes
      : job === "uptime" ? config.uptimeIntervalMinutes
        : config.retentionIntervalMinutes;
}

// One cleanup path for the manual button and the scheduler, so the two
// can never drift. Raw events go first in bounded batches, then replay
// chunks, heatmap points and error events, then sessions left with no
// events at all. Aggregates are not stored, so reports simply cover
// what remains.
export async function runRetentionForWebsite(websiteId: string, retentionDays: number) {
  const cutoff = new Date(Date.now() - retentionDays * 86400000);
  let events = 0;
  for (;;) {
    const batch = await prisma.websiteEvent.findMany({
      where: { websiteId, createdAt: { lt: cutoff } },
      select: { id: true }, take: 5000,
    });
    if (!batch.length) break;
    const result = await prisma.websiteEvent.deleteMany({
      where: { id: { in: batch.map((row) => row.id) } },
    });
    events += result.count;
    if (batch.length < 5000) break;
  }
  const [replays, heatmap, errors] = await Promise.all([
    prisma.sessionReplay.deleteMany({ where: { websiteId, startedAt: { lt: cutoff } } }),
    prisma.heatmapEvent.deleteMany({ where: { websiteId, createdAt: { lt: cutoff } } }),
    prisma.errorEvent.deleteMany({ where: { websiteId, createdAt: { lt: cutoff } } }),
  ]);
  const sessions = await prisma.session.deleteMany({
    where: { websiteId, createdAt: { lt: cutoff }, events: { none: {} } },
  });
  return {
    cutoff,
    deleted: {
      events, replayChunks: replays.count, heatmapEvents: heatmap.count,
      errorEvents: errors.count, sessions: sessions.count,
    },
  };
}

async function runRetention() {
  const settings = await prisma.pulseSiteSetting.findMany({
    where: { retentionDays: { gt: 0 }, retentionAutoDelete: true },
  });
  let items = 0;
  for (const setting of settings) {
    const result = await runRetentionForWebsite(setting.websiteId, setting.retentionDays);
    const removed = Object.values(result.deleted).reduce((sum, count) => sum + count, 0);
    items += removed;
    if (removed) {
      await audit({ id: "", username: "scheduler" }, "privacy.cleanup", setting.websiteId, {
        retentionDays: setting.retentionDays, automatic: true, ...result.deleted,
      });
    }
  }
  return { items, detail: `Retention cleanup across ${settings.length} website${settings.length === 1 ? "" : "s"}` };
}

export async function runSchedulerJob(job: SchedulerJob, owner = "manual") {
  const config = await schedulerConfig();
  const now = new Date();
  const leaseExpiresAt = new Date(now.getTime() + 5 * 60000);
  const claimed = await prisma.pulseSchedulerState.upsert({
    where: { job },
    create: { job, leaseOwner: owner, leaseExpiresAt },
    update: {},
  });
  if (claimed.leaseOwner && claimed.leaseOwner !== owner
    && claimed.leaseExpiresAt && claimed.leaseExpiresAt > now) {
    return { job, skipped: true, detail: "Another instance holds the lease for this job" };
  }
  await prisma.pulseSchedulerState.update({
    where: { job }, data: { leaseOwner: owner, leaseExpiresAt },
  });
  try {
    let items = 0;
    let detail = "";
    if (job === "alerts") {
      const result = await evaluateAllAlerts();
      items = result.evaluated;
      detail = `${result.evaluated} rule${result.evaluated === 1 ? "" : "s"} evaluated, ${result.fired} fired`;
    } else if (job === "reports") {
      const result = await sendDueReports();
      items = result.due;
      detail = `${result.due} digest${result.due === 1 ? "" : "s"} due, ${result.sent} delivered`;
    } else if (job === "uptime") {
      const result = await probeDueMonitors();
      items = result.due;
      detail = `${result.due} monitor${result.due === 1 ? "" : "s"} probed, ${result.up} up`;
    } else {
      const result = await runRetention();
      items = result.items;
      detail = result.detail;
    }
    const finished = new Date();
    await prisma.pulseSchedulerLog.create({ data: { job, ok: true, items, detail } });
    await prisma.pulseSchedulerState.update({
      where: { job },
      data: {
        lastRunAt: finished, lastResult: detail,
        nextDueAt: new Date(finished.getTime() + intervalFor(config, job) * 60000),
        leaseOwner: null, leaseExpiresAt: null,
      },
    });
    return { job, ok: true, items, detail };
  } catch (error) {
    const detail = error instanceof Error ? error.message.slice(0, 300) : "Job failed";
    await prisma.pulseSchedulerLog.create({ data: { job, ok: false, items: 0, detail } })
      .catch((logError) => console.error("Scheduler log write failed", logError));
    await prisma.pulseSchedulerState.update({
      where: { job },
      data: { lastRunAt: new Date(), lastResult: detail, leaseOwner: null, leaseExpiresAt: null },
    }).catch((stateError) => console.error("Scheduler state update failed", stateError));
    return { job, ok: false, items: 0, detail };
  }
}

export async function schedulerState() {
  const config = await schedulerConfig();
  const [states, logs] = await Promise.all([
    prisma.pulseSchedulerState.findMany(),
    prisma.pulseSchedulerLog.findMany({ orderBy: { createdAt: "desc" }, take: 40 }),
  ]);
  const byJob = new Map(states.map((state) => [state.job, state]));
  return {
    config: {
      enabled: config.enabled,
      alertsIntervalMinutes: config.alertsIntervalMinutes,
      reportsIntervalMinutes: config.reportsIntervalMinutes,
      uptimeIntervalMinutes: config.uptimeIntervalMinutes,
      retentionIntervalMinutes: config.retentionIntervalMinutes,
    },
    jobs: SCHEDULER_JOBS.map((job) => {
      const state = byJob.get(job);
      return {
        job,
        intervalMinutes: intervalFor(config, job),
        lastRunAt: state?.lastRunAt?.toISOString() ?? null,
        nextDueAt: state?.nextDueAt?.toISOString() ?? null,
        lastResult: state?.lastResult ?? null,
        running: Boolean(state?.leaseExpiresAt && state.leaseExpiresAt > new Date()),
      };
    }),
    logs: logs.map((log) => ({
      id: log.id, job: log.job, ok: log.ok, items: log.items, detail: log.detail,
      createdAt: log.createdAt.toISOString(),
    })),
  };
}

const globalForScheduler = globalThis as unknown as { pulseSchedulerStarted?: boolean };

export function startSchedulerLoop() {
  if (globalForScheduler.pulseSchedulerStarted) return;
  globalForScheduler.pulseSchedulerStarted = true;
  const owner = `instance-${randomBytes(4).toString("hex")}`;
  const tick = async () => {
    try {
      const config = await schedulerConfig();
      if (!config.enabled) return;
      const states = await prisma.pulseSchedulerState.findMany();
      const byJob = new Map(states.map((state) => [state.job, state]));
      for (const job of SCHEDULER_JOBS) {
        const state = byJob.get(job);
        const due = !state?.nextDueAt || state.nextDueAt <= new Date();
        if (due) await runSchedulerJob(job, owner);
      }
    } catch (error) {
      console.error("Pulse scheduler tick failed", error);
    }
  };
  setTimeout(tick, 15000);
  setInterval(tick, 60000);
}

// Cron triggers accept the shared secret header or an admin session.
// The Host header is never trusted for this: a caller can set it to
// anything when the app is reachable directly.
export async function assertCronCaller(req: Request) {
  const secret = process.env.CRON_SECRET;
  const given = req.headers.get("x-cron-secret") || "";
  if (secret && given && given.length === secret.length
    && timingSafeEqual(Buffer.from(given), Buffer.from(secret))) return;
  const user = await getAuthUser(req);
  if (user?.role === "admin" && user.authVia === "session" && user.authScope === "full" && !user.passwordChangeRequired) {
    const status = await twoFactorStatus(user);
    if (!status.required || status.enabled) return;
  }
  throw forbidden("Cron secret required");
}

export async function requireAdmin(req: Request) {
  const user = await getAuthUser(req);
  if (!user) throw unauthorized();
  if (user.authVia !== "session") {
    throw forbidden("API keys cannot be used here. Sign in with your account instead.");
  }
  if (user.authScope === "setup") throw forbidden("Two-factor setup required");
  const status = await twoFactorStatus(user);
  if (status.required && !status.enabled) throw forbidden("Two-factor setup required");
  if (user.passwordChangeRequired) throw forbidden("Password change required");
  if (user.role !== "admin") throw forbidden("This area is for admins");
  return user;
}

export { audit };
