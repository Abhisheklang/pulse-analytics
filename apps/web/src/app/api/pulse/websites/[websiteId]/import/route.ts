import { createHash } from "crypto";
import { z } from "zod";
import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { ApiError, badRequest } from "@/server/errors";
import { IMPORT_PRESETS, audit, parseCsv, uuidFromString } from "@/server/wave5";

export const GET = websiteRoute(async ({ websiteId }) => {
  const rows = await prisma.pulseImportLog.findMany({
    where: { websiteId }, orderBy: { createdAt: "desc" }, take: 30,
  });
  return {
    presets: Object.entries(IMPORT_PRESETS).map(([value, preset]) => ({
      value, label: preset.label,
      columns: Object.values(preset.columns).map((names) => names[0]),
    })),
    history: rows.map((row) => ({
      id: row.id, source: row.source, rowsImported: row.rowsImported,
      rowsSkipped: row.rowsSkipped, errors: row.errors,
      fileHash: row.fileHash ? row.fileHash.slice(0, 12) : null,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}, { update: true });

const cleanText = (value: string, max: number) =>
  value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

// CSV import. Preview mode runs every check and writes nothing. Import
// mode writes in batches. A file fingerprint stops the same file being
// imported twice, and each event id is derived from its content plus its
// occurrence among identical rows, so reordering a file does not double
// the numbers while genuinely repeated rows still count. Bad rows are
// skipped with a reason instead of failing the whole file.
export const POST = websiteRoute(async ({ websiteId, website, body, user }) => {
  const parsed = z.object({
    source: z.enum(["pulse", "spreadsheet", "serverlog"]),
    csv: z.string().min(1).max(2_000_000),
    mode: z.enum(["preview", "import"]).default("import"),
  }).safeParse(await body());
  if (!parsed.success) throw badRequest("Choose a preset and provide CSV text under 2 MB");
  const preset = IMPORT_PRESETS[parsed.data.source];
  const fileHash = createHash("sha256").update(parsed.data.csv).digest("hex");
  let table: string[][];
  try {
    table = parseCsv(parsed.data.csv.replace(/^\uFEFF/, ""));
  } catch {
    throw badRequest("The CSV has an unterminated quoted field");
  }
  if (table.length < 2) throw badRequest("The CSV needs a header row and at least one data row");
  if (table.length > 10001) {
    throw new ApiError(413, "payload-too-large", "Import at most 10,000 rows at a time");
  }
  const headers = table[0].map((h) => h.trim().toLowerCase());
  const namedHeaders = headers.filter(Boolean);
  if (new Set(namedHeaders).size !== namedHeaders.length) {
    throw badRequest("The header row repeats a column name. Rename the duplicate and try again.");
  }
  const columnFor = (field: string) => {
    for (const name of preset.columns[field]) {
      const index = headers.indexOf(name.toLowerCase());
      if (index >= 0) return index;
    }
    return -1;
  };
  const columns: Record<string, number> = {};
  for (const field of Object.keys(preset.columns)) columns[field] = columnFor(field);
  if (columns.timestamp < 0 || columns.path < 0) {
    throw badRequest(
      `This preset expects columns named ${preset.columns.timestamp[0]} and ${preset.columns.path[0]}`,
    );
  }
  const cell = (row: string[], field: string) =>
    columns[field] >= 0 ? (row[columns[field]] || "").trim() : "";

  const errors: { row: number; reason: string }[] = [];
  const sessions = new Map<string, Record<string, unknown>>();
  const events: Record<string, unknown>[] = [];
  const sample: { date: string; path: string; event: string | null }[] = [];
  const occurrences = new Map<string, number>();
  let skipped = 0;
  const now = Date.now();
  table.slice(1).forEach((row, index) => {
    const line = index + 2;
    const fail = (reason: string) => {
      skipped += 1;
      if (errors.length < 50) errors.push({ row: line, reason });
    };
    if (row.length > headers.length) return fail("Row has more cells than the header");
    const rawTime = cell(row, "timestamp");
    const at = /^\d+$/.test(rawTime)
      ? new Date(Number(rawTime) > 1e12 ? Number(rawTime) : Number(rawTime) * 1000)
      : new Date(rawTime);
    if (Number.isNaN(at.getTime())) return fail("Date could not be read");
    if (at.getTime() > now + 86400000) return fail("Date is in the future");
    if (at.getTime() < now - 5 * 365 * 86400000) return fail("Date is more than five years old");
    let path = cell(row, "path");
    if (!path) return fail("Page path is empty");
    if (/[\s\\]/.test(path)) return fail("Page path contains spaces or backslashes");
    try {
      if (/^https?:\/\//i.test(path)) path = new URL(path).pathname;
      else path = path.split(/[?#]/)[0];
      path = decodeURI(path);
    } catch { return fail("Page path could not be read"); }
    if (!path.startsWith("/")) path = `/${path}`;
    if (path.length > 500) return fail("Page path is too long");
    const distinctId = cleanText(cell(row, "distinctId"), 200) || null;
    const browser = cleanText(cell(row, "browser"), 60) || null;
    const sessionKey = distinctId || `import-${at.toISOString().slice(0, 10)}-${browser || ""}`;
    const sessionId = uuidFromString(`import:${websiteId}:${sessionKey}`);
    const existingSession = sessions.get(sessionId);
    if (!existingSession || at < (existingSession.createdAt as Date)) {
      const countryRaw = cleanText(cell(row, "country"), 10).toUpperCase();
      const deviceRaw = cleanText(cell(row, "device"), 30).toLowerCase();
      sessions.set(sessionId, {
        id: sessionId, websiteId, browser,
        os: cleanText(cell(row, "os"), 60) || null,
        device: ["desktop", "mobile", "tablet"].includes(deviceRaw) ? deviceRaw : null,
        country: /^[A-Z]{2}$/.test(countryRaw) ? countryRaw : null,
        distinctId, createdAt: at,
      });
    }
    const eventName = cleanText(cell(row, "event"), 100) || null;
    const title = cleanText(cell(row, "title"), 500) || null;
    const referrerRaw = cell(row, "referrer").replace(/^https?:\/\//i, "").split("/")[0]
      .split("@").pop()?.split(":")[0].toLowerCase() || "";
    const referrerDomain = /^[a-z0-9.-]{1,253}$/.test(referrerRaw) ? referrerRaw : null;
    const contentKey = [sessionKey, at.toISOString(), path, eventName || "", title || "", referrerDomain || ""].join("|");
    const occurrence = occurrences.get(contentKey) || 0;
    occurrences.set(contentKey, occurrence + 1);
    events.push({
      id: uuidFromString(`import-event:${websiteId}:${contentKey}:${occurrence}`),
      websiteId, sessionId,
      visitId: uuidFromString(`import-visit:${sessionId}:${at.toISOString().slice(0, 13)}`),
      urlPath: path, pageTitle: title, referrerDomain,
      eventType: eventName ? 2 : 1, eventName,
      hostname: website.domain, tag: "imported", createdAt: at,
    });
    if (sample.length < 5) sample.push({ date: at.toISOString(), path, event: eventName });
  });

  const previousFile = await prisma.pulseImportLog.findFirst({
    where: { websiteId, fileHash, rowsImported: { gt: 0 } },
    orderBy: { createdAt: "desc" },
  });
  let alreadyPresent = 0;
  for (let i = 0; i < events.length; i += 1000) {
    alreadyPresent += await prisma.websiteEvent.count({
      where: { id: { in: events.slice(i, i + 1000).map((event) => event.id as string) } },
    });
  }

  if (parsed.data.mode === "preview") {
    return {
      mode: "preview",
      rowsTotal: table.length - 1,
      rowsValid: events.length,
      rowsSkipped: skipped,
      wouldImport: events.length - alreadyPresent,
      duplicates: alreadyPresent,
      alreadyImportedFile: Boolean(previousFile),
      sample, errors,
    };
  }

  const sessionRows = [...sessions.values()];
  for (let i = 0; i < sessionRows.length; i += 1000) {
    await prisma.session.createMany({
      data: sessionRows.slice(i, i + 1000) as never, skipDuplicates: true,
    });
  }
  let imported = 0;
  for (let i = 0; i < events.length; i += 1000) {
    const result = await prisma.websiteEvent.createMany({
      data: events.slice(i, i + 1000) as never, skipDuplicates: true,
    });
    imported += result.count;
  }
  const duplicates = events.length - imported;
  const log = await prisma.pulseImportLog.create({
    data: {
      websiteId, source: parsed.data.source, fileHash,
      rowsImported: imported, rowsSkipped: skipped + duplicates,
      errors: errors as object,
    },
  });
  await audit(user, "data.import", websiteId, {
    source: parsed.data.source, rowsImported: imported,
    rowsSkipped: skipped + duplicates, duplicateFile: Boolean(previousFile),
  });
  return {
    id: log.id, mode: "import", rowsImported: imported,
    rowsSkipped: skipped + duplicates, duplicates,
    alreadyImportedFile: Boolean(previousFile), errors,
  };
}, { update: true });
