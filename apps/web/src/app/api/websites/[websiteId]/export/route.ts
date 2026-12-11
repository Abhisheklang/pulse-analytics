import { NextResponse } from "next/server";
import { getWebsiteForUser, requireUser } from "@/server/auth";
import { errorResponse, notFound } from "@/server/errors";
import { audit, exportRows, rangeFromQuery, rowsToCsv } from "@/server/wave5";

// Event export. Update rights only: a view-only member or a share link
// cannot take a copy of the raw data out.
export async function GET(req: Request, ctx: { params: Promise<{ websiteId: string }> }) {
  try {
    const user = await requireUser(req);
    const { websiteId } = await ctx.params;
    const website = await getWebsiteForUser(user, websiteId, true);
    if (!website) throw notFound("Website not found");
    const query = new URL(req.url).searchParams;
    const { start, end } = rangeFromQuery(query);
    const format = query.get("format") === "json" ? "json" : "csv";
    const rows = await exportRows(websiteId, start, end);
    await audit(user, "data.export", websiteId, { format, rows: rows.length });
    const stamp = new Date().toISOString().slice(0, 10);
    const name = website.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "website";
    if (format === "json") {
      return new NextResponse(JSON.stringify({ website: website.name, exportedAt: new Date().toISOString(), rows }, null, 2), {
        headers: {
          "content-type": "application/json",
          "content-disposition": `attachment; filename="${name}-events-${stamp}.json"`,
        },
      });
    }
    return new NextResponse(rowsToCsv(rows), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${name}-events-${stamp}.csv"`,
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
