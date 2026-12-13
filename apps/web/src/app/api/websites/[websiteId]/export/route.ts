import { NextResponse } from "next/server";
import { getWebsiteForUser, requireUser } from "@/server/auth";
import { errorResponse, notFound } from "@/server/errors";
import {
  audit, exportFileName, exportMeta, exportRows, exportTotal,
  rangeFromQuery, rowsToCsv,
} from "@/server/wave5";

// Event export. Update rights only: a view-only member or a share link
// cannot take a copy of the raw data out. A capped export records the
// truncation in the file itself: JSON carries truncated and total
// fields, the CSV filename carries rows exported, total in range, the
// date range and a truncated marker when capped.
export async function GET(req: Request, ctx: { params: Promise<{ websiteId: string }> }) {
  try {
    const user = await requireUser(req);
    const { websiteId } = await ctx.params;
    const website = await getWebsiteForUser(user, websiteId, true);
    if (!website) throw notFound("Website not found");
    const query = new URL(req.url).searchParams;
    const { start, end } = rangeFromQuery(query);
    const format = query.get("format") === "json" ? "json" : "csv";
    const [rows, total] = await Promise.all([
      exportRows(websiteId, start, end),
      exportTotal(websiteId, start, end),
    ]);
    const meta = exportMeta(rows.length, total);
    await audit(user, "data.export", websiteId, {
      format, rows: rows.length, total, truncated: meta.truncated,
    });
    const fileName = exportFileName(website.name, start, end, rows.length, total, format);
    const headers = {
      "content-disposition": `attachment; filename="${fileName}"`,
      "x-pulse-export-rows": String(meta.rowsExported),
      "x-pulse-export-total": String(meta.total),
      "x-pulse-export-truncated": String(meta.truncated),
    };
    if (format === "json") {
      return new NextResponse(JSON.stringify({
        website: website.name,
        exportedAt: new Date().toISOString(),
        range: { start: start.toISOString(), end: end.toISOString() },
        rowsExported: meta.rowsExported,
        total: meta.total,
        truncated: meta.truncated,
        rows,
      }, null, 2), {
        headers: { ...headers, "content-type": "application/json" },
      });
    }
    return new NextResponse(rowsToCsv(rows), {
      headers: { ...headers, "content-type": "text/csv; charset=utf-8" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
