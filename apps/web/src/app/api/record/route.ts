import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { CORS_HEADERS, readCache } from "@/server/ingestion";
import { ApiError, badRequest, errorResponse, readJson } from "@/server/errors";
import { maskReplayEvents, replayConfigOf } from "@/server/wave5";

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

// Recorder collection. The signed cache token from the tracker names the
// website, session and visit, so a recording can never be attached to a
// website the visitor did not actually load.
export async function POST(req: Request) {
  try {
    const body = (await readJson(req)) as { type?: string; payload?: Record<string, unknown> };
    const payload = body.payload || {};
    const cached = readCache(
      typeof payload.cache === "string" ? payload.cache : req.headers.get("x-pulse-cache") || undefined,
    );
    if (!cached) throw new ApiError(401, "unauthorized", "Recording needs a tracker session first");
    const website = await prisma.website.findFirst({
      where: { id: cached.websiteId, deletedAt: null },
    });
    if (!website) throw badRequest("Website not found");
    const config = replayConfigOf(website);
    if (!config.enabled) {
      return NextResponse.json(
        { ok: false, reason: "Recording is switched off for this website" },
        { headers: CORS_HEADERS },
      );
    }
    const type = body.type || "replay";
    if (type === "heatmap") {
      if (!config.heatmaps) {
        return NextResponse.json(
          { ok: false, reason: "Heatmap recording is switched off for this website" },
          { headers: CORS_HEADERS },
        );
      }
      const raw = Array.isArray(payload.events) ? payload.events.slice(0, 200) : [];
      const rows = [];
      for (const item of raw as Record<string, unknown>[]) {
        const kind = item.kind === "scroll" ? 2 : item.kind === "click" ? 1 : 0;
        if (!kind) continue;
        let urlPath = "/";
        try { urlPath = new URL(String(item.url || payload.url || "/"), "https://example.com").pathname.slice(0, 500); } catch { continue; }
        const num = (v: unknown, max: number) =>
          typeof v === "number" && Number.isFinite(v) ? Math.min(Math.max(v, 0), max) : null;
        rows.push({
          websiteId: website.id, sessionId: cached.sessionId, visitId: cached.visitId,
          urlPath, eventType: kind,
          x: num(item.x, 100000), y: num(item.y, 1000000),
          pageWidth: num(item.pageWidth, 100000) ? Math.round(num(item.pageWidth, 100000)!) : null,
          pageHeight: num(item.pageHeight, 1000000) ? Math.round(num(item.pageHeight, 1000000)!) : null,
          viewportWidth: num(item.viewportWidth, 100000) ? Math.round(num(item.viewportWidth, 100000)!) : null,
          viewportHeight: num(item.viewportHeight, 100000) ? Math.round(num(item.viewportHeight, 100000)!) : null,
          scrollPct: num(item.scrollPct, 100),
        });
      }
      if (rows.length) await prisma.heatmapEvent.createMany({ data: rows });
      return NextResponse.json({ ok: true, stored: rows.length }, { headers: CORS_HEADERS });
    }
    if (!config.replay) {
      return NextResponse.json(
        { ok: false, reason: "Session replay is switched off for this website" },
        { headers: CORS_HEADERS },
      );
    }
    const events = maskReplayEvents(payload.events, config.masking);
    if (!events.length) throw badRequest("No replay events in this chunk");
    const chunkIndex = typeof payload.chunkIndex === "number"
      ? Math.min(Math.max(Math.floor(payload.chunkIndex), 0), 1000) : 0;
    const startedAt = typeof payload.startedAt === "number" && payload.startedAt > 0
      ? new Date(payload.startedAt) : new Date();
    const offsets = events.map((e) => (typeof e.t === "number" ? e.t : 0));
    const endedAt = new Date(startedAt.getTime() + Math.max(...offsets, 0));
    let urlPath: string | null = null;
    try { urlPath = new URL(String(payload.url || "/"), "https://example.com").pathname.slice(0, 500); } catch { urlPath = null; }
    const existing = await prisma.sessionReplay.findUnique({
      where: { websiteId_visitId_chunkIndex: { websiteId: website.id, visitId: cached.visitId, chunkIndex } },
    });
    if (existing) {
      await prisma.sessionReplay.update({
        where: { id: existing.id },
        data: { events: events as object, eventCount: events.length, endedAt, urlPath },
      });
    } else {
      await prisma.sessionReplay.create({
        data: {
          websiteId: website.id, sessionId: cached.sessionId, visitId: cached.visitId,
          chunkIndex, events: events as object, eventCount: events.length,
          startedAt, endedAt, urlPath,
        },
      });
    }
    return NextResponse.json({ ok: true, stored: events.length }, { headers: CORS_HEADERS });
  } catch (error) {
    const res = errorResponse(error);
    for (const [k, v] of Object.entries(CORS_HEADERS)) res.headers.set(k, v);
    return res;
  }
}
