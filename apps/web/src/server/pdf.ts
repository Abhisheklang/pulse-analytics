// Monthly report PDF. Text renders with embedded subset Noto fonts
// (Latin, Devanagari, Japanese) so every supported language prints
// correctly, including shaped Devanagari. Runs of text pick the font
// for their script, so a Japanese site name in an English report and
// a Latin page path in a Hindi report both render. Characters outside
// the subsets show as the font missing-glyph box rather than breaking
// the file.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
// Devanagari shaping in fontkit runs on regenerator-compiled code.
import "regenerator-runtime/runtime";

export type PdfSection = { heading: string; lines: string[] };

type Script = "latin" | "devanagari" | "japanese";

function scriptOf(char: string): Script {
  const code = char.codePointAt(0) || 0;
  if ((code >= 0x0900 && code <= 0x097f) || (code >= 0xa8e0 && code <= 0xa8ff)) return "devanagari";
  if ((code >= 0x3000 && code <= 0x30ff) || (code >= 0x4e00 && code <= 0x9fff)
    || (code >= 0xff00 && code <= 0xff9f)) return "japanese";
  return "latin";
}

const FONT_FILES: Record<Script, string> = {
  latin: "noto-latin.ttf",
  devanagari: "noto-devanagari.ttf",
  japanese: "noto-japanese.ttf",
};

const fontCache = new Map<Script, Promise<Buffer>>();

function loadFontBytes(script: Script): Promise<Buffer> {
  let cached = fontCache.get(script);
  if (!cached) {
    const file = FONT_FILES[script];
    const candidates = [
      join(process.cwd(), "src/server/fonts", file),
      join(process.cwd(), "apps/web/src/server/fonts", file),
      join(process.cwd(), "apps/web/.next/server/fonts", file),
    ];
    cached = (async () => {
      for (const path of candidates) {
        try { return await readFile(path); } catch { /* try next */ }
      }
      throw new Error(`Report font missing: ${file}`);
    })();
    fontCache.set(script, cached);
  }
  return cached;
}

type Run = { text: string; script: Script };

function runsOf(text: string): Run[] {
  const runs: Run[] = [];
  for (const char of text) {
    const script = scriptOf(char);
    const last = runs[runs.length - 1];
    // Spaces and punctuation ride with the run before them so shaping
    // and spacing stay natural.
    if (last && (script === last.script || char === " " || char === "\u200c" || char === "\u200d")) {
      last.text += char;
    } else {
      runs.push({ text: char, script });
    }
  }
  return runs;
}

type Fonts = Record<Script, PDFFont>;

function textWidth(text: string, fonts: Fonts, size: number) {
  return runsOf(text).reduce(
    (sum, run) => sum + fonts[run.script].widthOfTextAtSize(run.text, size), 0);
}

function wrap(text: string, fonts: Fonts, size: number, maxWidth: number) {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) return [""];
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (current && textWidth(candidate, fonts, size) > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
    // A single word wider than the page (long path or URL) is cut by
    // characters so it still fits.
    while (textWidth(current, fonts, size) > maxWidth && current.length > 1) {
      let cut = current.length - 1;
      while (cut > 1 && textWidth(current.slice(0, cut), fonts, size) > maxWidth) cut -= 1;
      // Closing punctuation never starts a line.
      if ("。、）」ー・".includes(current[cut]) && cut > 1) cut -= 1;
      lines.push(current.slice(0, cut));
      current = current.slice(cut);
    }
  }
  if (current) lines.push(current);
  return lines;
}

type DrawLine = { text: string; size: number; gap: number; color: [number, number, number] };

const INK: [number, number, number] = [0.09, 0.09, 0.12];
const MUTED: [number, number, number] = [0.35, 0.35, 0.42];
const BRAND: [number, number, number] = [0.12, 0.11, 0.36];
const LEFT = 48;
const WIDTH = 595 - LEFT * 2;

function neededScripts(input: {
  siteName: string; siteDomain?: string | null; title: string;
  periodLabel: string; generatedLabel: string; sections: PdfSection[];
}): Set<Script> {
  const needed = new Set<Script>(["latin"]);
  const all = [input.siteName, input.siteDomain || "", input.title,
    input.periodLabel, input.generatedLabel,
    ...input.sections.flatMap((s) => [s.heading, ...s.lines])].join(" ");
  for (const char of all) needed.add(scriptOf(char));
  return needed;
}

export async function buildReportPdf(input: {
  siteName: string;
  siteDomain?: string | null;
  title: string;
  periodLabel: string;
  generatedLabel: string;
  sections: PdfSection[];
}): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const coverage = {} as Record<Script, Set<number>>;
  for (const script of neededScripts(input)) {
    coverage[script] = new Set(
      (fontkit as unknown as { create(b: Buffer): { characterSet: number[] } })
        .create(await loadFontBytes(script)).characterSet);
  }
  const clean = (text: string) => [...text.replace(/[\t\r\n]+/g, " ")].map((char) => {
    const script = scriptOf(char);
    return coverage[script]?.has(char.codePointAt(0) || 0) ? char : "?";
  }).join("");
  input = {
    ...input,
    siteName: clean(input.siteName),
    siteDomain: input.siteDomain ? clean(input.siteDomain) : input.siteDomain,
    title: clean(input.title), periodLabel: clean(input.periodLabel),
    generatedLabel: clean(input.generatedLabel),
    sections: input.sections.map((s) => ({
      heading: clean(s.heading), lines: s.lines.map(clean),
    })),
  };
  const needed = neededScripts(input);
  const fonts = {} as Fonts;
  for (const script of needed) {
    fonts[script] = await doc.embedFont(await loadFontBytes(script), { subset: true });
  }

  const lines: DrawLine[] = [];
  const push = (text: string, size: number, gap: number, color = INK) => {
    for (const piece of wrap(text, fonts, size, WIDTH)) {
      lines.push({ text: piece, size, gap, color });
    }
  };
  push(input.siteName.slice(0, 80), 22, 30, BRAND);
  if (input.siteDomain) push(input.siteDomain.slice(0, 80), 11, 18, MUTED);
  push(input.title.slice(0, 90), 15, 24);
  push(input.periodLabel.slice(0, 110), 11, 16);
  push(input.generatedLabel.slice(0, 110), 10, 26, MUTED);
  for (const section of input.sections.slice(0, 12)) {
    push(section.heading.slice(0, 90), 13, 22, BRAND);
    for (const raw of section.lines.slice(0, 40)) push(raw, 11, 16);
    lines.push({ text: "", size: 11, gap: 10, color: INK });
  }

  const newPage = (): PDFPage => {
    const fresh = doc.addPage([595, 842]);
    fresh.drawRectangle({
      x: 0, y: 822, width: 595, height: 20, color: rgb(...BRAND),
    });
    return fresh;
  };
  let page = newPage();
  let cursor = 790;
  for (const line of lines) {
    if (cursor - line.gap < 56) { page = newPage(); cursor = 790; }
    cursor -= line.gap;
    if (!line.text) continue;
    let x = LEFT;
    for (const run of runsOf(line.text)) {
      page.drawText(run.text, {
        x, y: cursor, size: line.size,
        font: fonts[run.script], color: rgb(...line.color),
      });
      x += fonts[run.script].widthOfTextAtSize(run.text, line.size);
    }
  }
  return Buffer.from(await doc.save());
}

export function pdfFileName(siteName: string, at = new Date()) {
  const slug = siteName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    .slice(0, 40) || "website";
  return `${slug}-monthly-report-${at.toISOString().slice(0, 7)}.pdf`;
}
