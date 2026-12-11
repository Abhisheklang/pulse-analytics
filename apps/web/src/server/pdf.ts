// A small PDF writer for the monthly report. It writes plain text pages
// with the standard Helvetica fonts, so no font files or extra packages
// are needed. Every string is escaped for the PDF text operators and
// non Latin-1 characters are replaced, so site names and page paths
// cannot break out of the content stream.

export type PdfSection = { heading: string; lines: string[] };

function pdfText(value: string) {
  return value
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function wrap(line: string, width = 92) {
  const words = line.split(/\s+/).filter(Boolean);
  if (!words.length) return [""];
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const piece = word.length > width ? word.slice(0, width) : word;
    if (current && current.length + 1 + piece.length > width) {
      lines.push(current);
      current = piece;
    } else {
      current = current ? `${current} ${piece}` : piece;
    }
  }
  if (current) lines.push(current);
  return lines;
}

type DrawLine = { text: string; size: number; bold: boolean; gap: number; color?: string };

export function buildReportPdf(input: {
  siteName: string;
  siteDomain?: string | null;
  title: string;
  periodLabel: string;
  generatedAt: Date;
  sections: PdfSection[];
}) {
  const lines: DrawLine[] = [
    { text: input.siteName.slice(0, 80), size: 22, bold: true, gap: 30, color: "0.12 0.11 0.36" },
    ...(input.siteDomain
      ? [{ text: input.siteDomain.slice(0, 80), size: 11, bold: false, gap: 18, color: "0.35 0.35 0.42" } as DrawLine]
      : []),
    { text: input.title.slice(0, 90), size: 15, bold: true, gap: 24 },
    { text: input.periodLabel.slice(0, 110), size: 11, bold: false, gap: 16 },
    {
      text: `Generated ${input.generatedAt.toISOString().slice(0, 10)} by Pulse`,
      size: 10, bold: false, gap: 26, color: "0.35 0.35 0.42",
    },
  ];
  for (const section of input.sections.slice(0, 12)) {
    lines.push({ text: section.heading.slice(0, 90), size: 13, bold: true, gap: 22 });
    for (const raw of section.lines.slice(0, 40)) {
      for (const piece of wrap(raw)) {
        lines.push({ text: piece, size: 11, bold: false, gap: 16 });
      }
    }
    lines.push({ text: "", size: 11, bold: false, gap: 10 });
  }

  // Lay lines out on A4 pages.
  const pages: DrawLine[][] = [[]];
  let y = 790;
  for (const line of lines) {
    if (y - line.gap < 56) {
      pages.push([]);
      y = 790;
    }
    pages[pages.length - 1].push(line);
    y -= line.gap;
  }

  const objects: string[] = [];
  const addObject = (body: string) => {
    objects.push(body);
    return objects.length; // 1-based object number
  };
  // Reserve 1 catalog, 2 pages, 3 regular font, 4 bold font.
  objects.push("", "", "", "");
  const pageObjectNumbers: number[] = [];
  for (const pageLines of pages) {
    let cursor = 790;
    const ops: string[] = [
      "0.12 0.11 0.36 rg 0 822 595 20 re f",
    ];
    for (const line of pageLines) {
      cursor -= line.gap;
      if (!line.text) continue;
      ops.push(
        `BT /${line.bold ? "F2" : "F1"} ${line.size} Tf ${line.color || "0.09 0.09 0.12"} rg `
        + `48 ${cursor} Td (${pdfText(line.text)}) Tj ET`,
      );
    }
    const stream = ops.join("\n");
    const contentNumber = addObject(
      `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`,
    );
    const pageNumber = addObject(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] `
      + `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentNumber} 0 R >>`,
    );
    pageObjectNumbers.push(pageNumber);
  }
  objects[0] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[1] = `<< /Type /Pages /Kids [${pageObjectNumbers.map((n) => `${n} 0 R`).join(" ")}] /Count ${pageObjectNumbers.length} >>`;
  objects[2] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefAt = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

export function pdfFileName(siteName: string, at = new Date()) {
  const slug = siteName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    .slice(0, 40) || "website";
  return `${slug}-monthly-report-${at.toISOString().slice(0, 7)}.pdf`;
}
