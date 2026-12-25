// Monthly report PDF. Text renders with embedded subset Noto fonts so
// site names, goal names, page paths and referrers print in their own
// script: Latin, Cyrillic and Greek, Devanagari and the other Indic
// scripts, Arabic, Hebrew, Thai, Lao, Khmer, Myanmar, Tibetan,
// Mongolian, Armenian, Georgian, Ethiopic, Chinese, Japanese, Korean
// and emoji. Runs of text pick the font for their script, with a
// coverage fallback across every bundled font, so a mixed-script name
// renders whole. Characters no bundled font covers show as a question
// mark rather than breaking the file.
//
// Extraction: shaped glyphs are drawn in visual order, which scrambles
// copy and search for scripts that reorder (Hindi i-matra and reph).
// Each drawn line therefore carries ActualText marked content with the
// logical text, inside the text object, so extractors that honour it
// return the line exactly as written. Lines containing right-to-left
// runs skip ActualText: extractors already reverse those glyph runs
// back to logical order, and ActualText would be reversed with them.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  PDFDocument, PDFHexString, PDFName, PDFOperator, PDFOperatorNames, beginText, endText,
  rgb, setFillingRgbColor, setFontAndSize, setTextMatrix, showText,
  type PDFFont, type PDFPage,
} from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
// Devanagari shaping in fontkit runs on regenerator-compiled code.
import "regenerator-runtime/runtime";

export type PdfSection = { heading: string; lines: string[] };

const FONT_FILES = {
  latin: "noto-latin.ttf",
  devanagari: "noto-devanagari.ttf",
  bengali: "noto-bengali.ttf",
  gurmukhi: "noto-gurmukhi.ttf",
  gujarati: "noto-gujarati.ttf",
  oriya: "noto-oriya.ttf",
  tamil: "noto-tamil.ttf",
  telugu: "noto-telugu.ttf",
  kannada: "noto-kannada.ttf",
  malayalam: "noto-malayalam.ttf",
  sinhala: "noto-sinhala.ttf",
  thai: "noto-thai.ttf",
  lao: "noto-lao.ttf",
  tibetan: "noto-tibetan.ttf",
  myanmar: "noto-myanmar.ttf",
  georgian: "noto-georgian.ttf",
  hangul: "noto-korean.ttf",
  ethiopic: "noto-ethiopic.ttf",
  khmer: "noto-khmer.ttf",
  mongolian: "noto-mongolian.ttf",
  hebrew: "noto-hebrew.ttf",
  arabic: "noto-arabic.ttf",
  armenian: "noto-armenian.ttf",
  chinese: "noto-chinese-simplified.ttf",
  japanese: "noto-japanese.ttf",
  emoji: "noto-emoji.ttf",
} as const;

type Script = keyof typeof FONT_FILES;
const ALL_SCRIPTS = Object.keys(FONT_FILES) as Script[];
const RTL_SCRIPTS: ReadonlySet<Script> = new Set(["arabic", "hebrew"]);

// Primary script for a code point. Han characters follow the report
// language: Japanese reports use Japanese glyph forms, other reports
// use Chinese forms, and the coverage fallback catches the rest.
function scriptOf(code: number, locale: string): Script {
  if (code >= 0x0900 && code <= 0x097f) return "devanagari";
  if (code >= 0xa8e0 && code <= 0xa8ff) return "devanagari";
  if (code >= 0x0980 && code <= 0x09ff) return "bengali";
  if (code >= 0x0a00 && code <= 0x0a7f) return "gurmukhi";
  if (code >= 0x0a80 && code <= 0x0aff) return "gujarati";
  if (code >= 0x0b00 && code <= 0x0b7f) return "oriya";
  if (code >= 0x0b80 && code <= 0x0bff) return "tamil";
  if (code >= 0x0c00 && code <= 0x0c7f) return "telugu";
  if (code >= 0x0c80 && code <= 0x0cff) return "kannada";
  if (code >= 0x0d00 && code <= 0x0d7f) return "malayalam";
  if (code >= 0x0d80 && code <= 0x0dff) return "sinhala";
  if (code >= 0x0e00 && code <= 0x0e7f) return "thai";
  if (code >= 0x0e80 && code <= 0x0eff) return "lao";
  if (code >= 0x0f00 && code <= 0x0fff) return "tibetan";
  if (code >= 0x1000 && code <= 0x109f) return "myanmar";
  if ((code >= 0x10a0 && code <= 0x10ff) || (code >= 0x2d00 && code <= 0x2d2f)
    || (code >= 0x1c90 && code <= 0x1cbf)) return "georgian";
  if ((code >= 0x1100 && code <= 0x11ff) || (code >= 0x3130 && code <= 0x318f)
    || (code >= 0xa960 && code <= 0xa97f) || (code >= 0xac00 && code <= 0xd7af)) return "hangul";
  if ((code >= 0x1200 && code <= 0x137f) || (code >= 0x1380 && code <= 0x139f)
    || (code >= 0x2d80 && code <= 0x2ddf)) return "ethiopic";
  if (code >= 0x1780 && code <= 0x17ff) return "khmer";
  if (code >= 0x1800 && code <= 0x18af) return "mongolian";
  if ((code >= 0x0590 && code <= 0x05ff) || (code >= 0xfb1d && code <= 0xfb4f)) return "hebrew";
  if ((code >= 0x0600 && code <= 0x06ff) || (code >= 0x0750 && code <= 0x077f)
    || (code >= 0x08a0 && code <= 0x08ff) || (code >= 0xfb50 && code <= 0xfdff)
    || (code >= 0xfe70 && code <= 0xfeff)) return "arabic";
  if ((code >= 0x0530 && code <= 0x058f) || (code >= 0xfb13 && code <= 0xfb17)) return "armenian";
  if ((code >= 0x3040 && code <= 0x30ff) || (code >= 0x31f0 && code <= 0x31ff)
    || (code >= 0xff00 && code <= 0xff9f)) return "japanese";
  if ((code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3400 && code <= 0x4dbf)
    || (code >= 0xf900 && code <= 0xfaff)) return locale === "ja" ? "japanese" : "chinese";
  if ((code >= 0x1f000 && code <= 0x1faff) || (code >= 0x2600 && code <= 0x27bf)
    || code === 0x2b50 || code === 0x203c || code === 0x2049) return "emoji";
  return "latin";
}

const fontCache = new Map<Script, Promise<Buffer>>();
const coverageCache = new Map<Script, Promise<Set<number>>>();
type FkFont = {
  characterSet: number[];
  unitsPerEm: number;
  layout(text: string): {
    glyphs: { id: number }[];
    positions: { xAdvance: number; xOffset: number; yOffset: number }[];
  };
};
const fkCache = new Map<Script, Promise<FkFont>>();

function fkFont(script: Script): Promise<FkFont> {
  let cached = fkCache.get(script);
  if (!cached) {
    cached = loadFontBytes(script).then((bytes) =>
      (fontkit as unknown as { create(b: Buffer): FkFont }).create(bytes));
    fkCache.set(script, cached);
  }
  return cached;
}
const fkLoaded = new Map<Script, FkFont>();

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

function coverageOf(script: Script): Promise<Set<number>> {
  let cached = coverageCache.get(script);
  if (!cached) {
    cached = fkFont(script).then((font) => {
      fkLoaded.set(script, font);
      return new Set(font.characterSet);
    });
    coverageCache.set(script, cached);
  }
  return cached;
}

// The font that will draw one character: its own script first, then
// every other bundled font, so coverage gaps in one subset (a
// traditional Han character, a rare syllable) still render. Null when
// no bundled font covers the character.
async function fontFor(code: number, locale: string): Promise<Script | null> {
  const primary = scriptOf(code, locale);
  if ((await coverageOf(primary)).has(code)) return primary;
  for (const script of ALL_SCRIPTS) {
    if (script !== primary && (await coverageOf(script)).has(code)) return script;
  }
  return null;
}

type Run = { text: string; script: Script };

// Assign every character a font and group neighbours into runs. Spaces
// and joiners ride with the run before them so shaping and spacing
// stay natural. Uncovered characters become a question mark in the
// Latin font. Returns the cleaned text too, which is what ActualText
// reports, so extraction matches what is on the page.
async function runsOf(text: string, locale: string): Promise<{ runs: Run[]; clean: string }> {
  const runs: Run[] = [];
  let clean = "";
  for (const char of text) {
    const code = char.codePointAt(0) || 0;
    const last = runs[runs.length - 1];
    if (code === 0xfe0e || code === 0xfe0f) continue;
    if (last && (char === " " || char === "\u200c" || char === "\u200d")) {
      last.text += char;
      clean += char;
      continue;
    }
    const script = await fontFor(code, locale);
    const shown = script ? char : "?";
    const use = script || "latin";
    if (last && last.script === use) last.text += shown;
    else runs.push({ text: shown, script: use });
    clean += shown;
  }
  return { runs, clean };
}

type Fonts = Partial<Record<Script, PDFFont>>;

type GlyphPos = { id: number; xAdvance: number; xOffset: number; yOffset: number };

function layoutRun(run: Run): GlyphPos[] {
  const fk = fkLoaded.get(run.script);
  if (!fk) return [];
  const scale = 1 / fk.unitsPerEm;
  try {
    const laid = fk.layout(run.text);
    return laid.glyphs.map((glyph, index) => ({
      id: glyph.id,
      xAdvance: laid.positions[index].xAdvance * scale,
      xOffset: laid.positions[index].xOffset * scale,
      yOffset: laid.positions[index].yOffset * scale,
    }));
  } catch {
    // A shaping failure in one script must never break the report.
    // Fall back to per-grapheme layout, then a rough estimate.
    const out: GlyphPos[] = [];
    for (const part of graphemes.segment(run.text)) {
      try {
        const laid = fk.layout(part.segment);
        laid.glyphs.forEach((glyph, index) => out.push({
          id: glyph.id,
          xAdvance: laid.positions[index].xAdvance * scale,
          xOffset: laid.positions[index].xOffset * scale,
          yOffset: laid.positions[index].yOffset * scale,
        }));
      } catch {
        out.push({ id: 0, xAdvance: 0.6, xOffset: 0, yOffset: 0 });
      }
    }
    return out;
  }
}

function runWidth(run: Run, fonts: Fonts, size: number) {
  const glyphs = layoutRun(run);
  if (glyphs.length) {
    return glyphs.reduce((sum, glyph) => sum + glyph.xAdvance, 0) * size;
  }
  try {
    return fonts[run.script]!.widthOfTextAtSize(run.text, size);
  } catch {
    return run.text.length * size * 0.6;
  }
}

// Widths need runs, and runs need coverage lookups, so wrapping works
// on pre-measured words. A word is a list of runs with a total width.
type Word = { text: string; runs: Run[]; width: number };

async function measureWords(text: string, locale: string, fonts: Fonts, size: number) {
  const words: Word[] = [];
  for (const raw of text.split(/\s+/).filter(Boolean)) {
    const { runs, clean } = await runsOf(raw, locale);
    words.push({
      text: clean, runs,
      width: runs.reduce((sum, run) => sum + runWidth(run, fonts, size), 0),
    });
  }
  return words;
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

// Cut one over-wide word into page-width pieces at grapheme
// boundaries, so combining marks and emoji sequences stay whole.
async function cutWord(word: Word, locale: string, fonts: Fonts, size: number, maxWidth: number) {
  const pieces: Word[] = [];
  let rest = word.text;
  while (rest) {
    const whole = await measureWords(rest, locale, fonts, size);
    if (whole[0].width <= maxWidth || [...graphemes.segment(rest)].length <= 1) {
      pieces.push(whole[0]);
      break;
    }
    const parts = [...graphemes.segment(rest)].map((part) => part.segment);
    let count = parts.length - 1;
    let head = parts.slice(0, count).join("");
    while (count > 1
      && (await measureWords(head, locale, fonts, size))[0].width > maxWidth) {
      count -= 1;
      head = parts.slice(0, count).join("");
    }
    // Closing punctuation never starts a line.
    if ("。、）」ー・".includes(parts[count]) && count > 1) {
      count -= 1;
      head = parts.slice(0, count).join("");
    }
    pieces.push((await measureWords(head, locale, fonts, size))[0]);
    rest = parts.slice(count).join("");
  }
  return pieces;
}

type Line = { text: string; runs: Run[]; width: number; size: number; gap: number; color: [number, number, number] };

const INK: [number, number, number] = [0.09, 0.09, 0.12];
const MUTED: [number, number, number] = [0.35, 0.35, 0.42];
const BRAND: [number, number, number] = [0.12, 0.11, 0.36];
const LEFT = 48;
const WIDTH = 595 - LEFT * 2;

async function wrapLine(
  text: string, locale: string, fonts: Fonts, size: number, gap: number,
  color: [number, number, number],
): Promise<Line[]> {
  const spaceWidth = fonts.latin!.widthOfTextAtSize(" ", size);
  const words: Word[] = [];
  for (const word of await measureWords(text, locale, fonts, size)) {
    if (word.width > WIDTH) words.push(...await cutWord(word, locale, fonts, size, WIDTH));
    else words.push(word);
  }
  if (!words.length) return [{ text: "", runs: [], width: 0, size, gap, color }];
  const lines: Line[] = [];
  let current: Word[] = [];
  let width = 0;
  const flush = () => {
    if (!current.length) return;
    const runs: Run[] = [];
    current.forEach((word, index) => {
      if (index > 0) {
        const last = runs[runs.length - 1];
        if (last) last.text += " ";
        else runs.push({ text: " ", script: "latin" });
      }
      for (const run of word.runs) {
        const last = runs[runs.length - 1];
        if (last && last.script === run.script) last.text += run.text;
        else runs.push({ ...run });
      }
    });
    lines.push({
      text: current.map((word) => word.text).join(" "),
      runs, width, size, gap, color,
    });
    current = [];
    width = 0;
  };
  for (const word of words) {
    const extra = current.length ? spaceWidth + word.width : word.width;
    if (current.length && width + extra > WIDTH) flush();
    width += current.length ? spaceWidth + word.width : word.width;
    current.push(word);
  }
  flush();
  return lines;
}

// Visual order for one line. Runs are logical order; right-to-left
// runs (Arabic, Hebrew) and the runs around them reorder by the
// simplified bidi level rules: base direction from the first strong
// run, levels, then reverse contiguous sequences from the highest
// level down. Glyphs inside a right-to-left run are already shaped
// in visual order by fontkit.
function visualRuns(runs: Run[]): { ordered: Run[]; rtlBase: boolean } {
  const dir = runs.map((run) => {
    if (RTL_SCRIPTS.has(run.script)) return "R";
    if (/^[\s\p{P}\p{S}]+$/u.test(run.text)) return "N";
    return "L";
  });
  const firstStrong = dir.find((d) => d !== "N");
  const rtlBase = firstStrong === "R";
  if (!dir.includes("R")) return { ordered: runs, rtlBase: false };
  const base = rtlBase ? 1 : 0;
  const levels = dir.map((d, index) => {
    if (d === "R") return 1;
    if (d === "L") return rtlBase ? 2 : 0;
    const before = dir.slice(0, index).reverse().find((x) => x !== "N");
    const after = dir.slice(index + 1).find((x) => x !== "N");
    if (before && before === after) return before === "R" ? 1 : rtlBase ? 2 : 0;
    return base;
  });
  const ordered = runs.map((run, index) => ({ run, level: levels[index] }));
  const highest = Math.max(...levels);
  for (let level = highest; level >= 1; level -= 1) {
    let start = -1;
    for (let i = 0; i <= ordered.length; i += 1) {
      if (i < ordered.length && ordered[i].level >= level) {
        if (start < 0) start = i;
      } else if (start >= 0) {
        ordered.splice(start, i - start, ...ordered.slice(start, i).reverse());
        start = -1;
      }
    }
  }
  return { ordered: ordered.map((entry) => entry.run), rtlBase };
}

function actualTextOp(text: string) {
  let hex = "FEFF";
  for (let i = 0; i < text.length; i += 1) {
    hex += text.charCodeAt(i).toString(16).padStart(4, "0").toUpperCase();
  }
  return PDFOperator.of(PDFOperatorNames.BeginMarkedContentSequence, [
    PDFName.of("Span"), `<< /ActualText <${hex}> >>`,
  ]);
}

export async function buildReportPdf(input: {
  siteName: string;
  siteDomain?: string | null;
  title: string;
  periodLabel: string;
  generatedLabel: string;
  sections: PdfSection[];
  locale?: string;
}): Promise<Buffer> {
  const locale = input.locale || "en";
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(`${input.siteName} - ${input.title}`);
  doc.setAuthor("Pulse");
  doc.setLanguage(locale);

  const blocks: { text: string; size: number; gap: number; color: [number, number, number] }[] = [
    { text: input.siteName.slice(0, 80), size: 22, gap: 30, color: BRAND },
  ];
  if (input.siteDomain) {
    blocks.push({ text: input.siteDomain.slice(0, 80), size: 11, gap: 18, color: MUTED });
  }
  blocks.push(
    { text: input.title.slice(0, 90), size: 15, gap: 24, color: INK },
    { text: input.periodLabel.slice(0, 110), size: 11, gap: 16, color: INK },
    { text: input.generatedLabel.slice(0, 110), size: 10, gap: 26, color: MUTED },
  );
  for (const section of input.sections.slice(0, 12)) {
    blocks.push({ text: section.heading.slice(0, 90), size: 13, gap: 22, color: BRAND });
    for (const raw of section.lines.slice(0, 40)) {
      blocks.push({ text: raw, size: 11, gap: 16, color: INK });
    }
    blocks.push({ text: "", size: 11, gap: 10, color: INK });
  }
  for (const block of blocks) block.text = block.text.replace(/[\t\r\n]+/g, " ");

  // Embed only the fonts this report uses. Assignment runs first with
  // coverage lookups, so collect scripts from a measuring pass over
  // every character, then embed and wrap with real widths.
  const needed = new Set<Script>(["latin"]);
  for (const block of blocks) {
    for (const char of block.text) {
      const script = await fontFor(char.codePointAt(0) || 0, locale);
      if (script) needed.add(script);
    }
  }
  const fonts: Fonts = {};
  for (const script of needed) {
    await coverageOf(script);
    // The bundled fonts are already subsets. Embedding them whole
    // keeps every glyph: the PDF subsetter corrupts some glyph
    // outlines in these fonts, which showed as missing characters.
    fonts[script] = await doc.embedFont(await loadFontBytes(script), { subset: false });
  }

  const lines: Line[] = [];
  for (const block of blocks) {
    if (!block.text) {
      lines.push({ text: "", runs: [], width: 0, size: block.size, gap: block.gap, color: block.color });
    } else {
      lines.push(...await wrapLine(block.text, locale, fonts, block.size, block.gap, block.color));
    }
  }

  const newPage = (): PDFPage => {
    const fresh = doc.addPage([595, 842]);
    fresh.drawRectangle({
      x: 0, y: 822, width: 595, height: 20, color: rgb(...BRAND),
    });
    return fresh;
  };
  let page = newPage();
  let fontKeys: Partial<Record<Script, PDFName>> = {};
  const keysForPage = () => {
    fontKeys = {};
    for (const script of needed) {
      fontKeys[script] = page.node.newFontDictionary(fonts[script]!.name, fonts[script]!.ref);
    }
  };
  keysForPage();
  let cursor = 790;
  for (const line of lines) {
    if (cursor - line.gap < 56) { page = newPage(); keysForPage(); cursor = 790; }
    cursor -= line.gap;
    if (!line.text) continue;
    const { ordered, rtlBase } = visualRuns(line.runs);
    const hasRtl = line.runs.some((run) => RTL_SCRIPTS.has(run.script));
    const ops = [beginText(), setFillingRgbColor(...line.color)];
    if (!hasRtl) ops.push(actualTextOp(line.text));
    let x = rtlBase ? LEFT + Math.max(0, WIDTH - line.width) : LEFT;
    for (const run of ordered) {
      const rtl = RTL_SCRIPTS.has(run.script);
      if (hasRtl) {
        // Per-run ActualText. Right-to-left run text is reversed so
        // extractors that reverse right-to-left glyph runs return
        // the logical text.
        ops.push(actualTextOp(rtl ? [...run.text].reverse().join("") : run.text));
      }
      // Right-to-left runs draw word by word from the right: glyphs
      // inside a word are shaped in visual order, words are not.
      const pieces = rtl
        ? run.text.split(" ").filter(Boolean).map((word) => ({ text: word, script: run.script }))
        : [run];
      const pieceWidths = pieces.map((piece) => runWidth(piece, fonts, line.size));
      const spaceWidth = rtl && pieces.length > 1
        ? runWidth({ text: " ", script: run.script }, fonts, line.size) : 0;
      let pieceX = rtl
        ? x + pieceWidths.reduce((a, b) => a + b, 0) + spaceWidth * (pieces.length - 1)
        : x;
      pieces.forEach((piece, index) => {
        if (rtl) pieceX -= pieceWidths[index];
        let glyphX = pieceX;
        for (const glyph of layoutRun(piece)) {
          if (glyph.id > 0) {
            ops.push(
              setFontAndSize(fontKeys[run.script]!, line.size),
              setTextMatrix(1, 0, 0, 1,
                glyphX + glyph.xOffset * line.size,
                cursor + glyph.yOffset * line.size),
              showText(PDFHexString.of(glyph.id.toString(16).padStart(4, "0"))),
            );
          }
          glyphX += glyph.xAdvance * line.size;
        }
        if (rtl) pieceX -= spaceWidth;
      });
      if (hasRtl) {
        ops.push(PDFOperator.of(PDFOperatorNames.EndMarkedContent, []));
      }
      x += runWidth(run, fonts, line.size);
    }
    if (!hasRtl) {
      ops.push(PDFOperator.of(PDFOperatorNames.EndMarkedContent, []));
    }
    ops.push(endText());
    page.pushOperators(...ops);
  }
  return Buffer.from(await doc.save());
}

export function pdfFileName(siteName: string, at = new Date()) {
  const slug = siteName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    .slice(0, 40) || "website";
  return `${slug}-monthly-report-${at.toISOString().slice(0, 7)}.pdf`;
}
