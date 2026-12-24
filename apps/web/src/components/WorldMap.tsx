"use client";
import { translate as pulseT } from "../i18n";
import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { formatNumber } from "@/lib/api";

// Tile-grid country map: one tile per country, placed roughly where the
// country sits, shaded by visitor count. It reads clearly at small sizes
// and needs no map data download.
const TILES: Record<string, [number, number]> = {
  CA: [2, 1], US: [3, 2], MX: [3, 3], GT: [2, 4], CU: [4, 4], CO: [4, 5],
  PE: [4, 6], BR: [6, 6], CL: [4, 8], AR: [5, 8], IS: [8, 0], IE: [9, 1],
  GB: [10, 1], NO: [11, 0], SE: [12, 0], FI: [13, 0], DK: [11, 1],
  NL: [11, 2], BE: [10, 2], DE: [12, 2], PL: [13, 2], FR: [10, 3],
  ES: [10, 4], PT: [9, 4], IT: [12, 4], CH: [11, 3], AT: [13, 3],
  CZ: [14, 2], HU: [14, 3], RO: [15, 3], UA: [15, 2], GR: [14, 5],
  TR: [16, 4], RU: [17, 1], MA: [10, 5], DZ: [11, 5], EG: [14, 6],
  NG: [11, 7], KE: [14, 8], ZA: [13, 10], SA: [16, 6], AE: [17, 6],
  IL: [15, 5], IR: [18, 5], PK: [19, 5], IN: [20, 6], BD: [21, 6],
  CN: [22, 4], JP: [24, 4], KR: [23, 4], TW: [23, 5], HK: [22, 5],
  SG: [21, 8], MY: [21, 7], ID: [22, 8], TH: [20, 7], VN: [22, 6],
  PH: [23, 6], AU: [23, 10], NZ: [25, 11],
};

export default function WorldMap({ rows }: { rows: { x: string; y: number }[] }) {
  const [zoom, setZoom] = useState(1);
  const [hover, setHover] = useState("");
  const values = new Map(rows.map((row) => [row.x.toUpperCase(), row.y]));
  const max = Math.max(...rows.map((row) => row.y), 1);
  const unmapped = rows.filter((row) => !TILES[row.x.toUpperCase()] && row.x !== "(none)");
  const tile = 22;
  const width = 27 * tile;
  const height = 13 * tile;
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <span className="muted small" style={{ flex: 1 }}>
          {hover || pulseT("One tile per country, shaded by pageviews.")}
        </span>
        <button type="button" className="btn quiet sm" aria-label={pulseT("Zoom map out")}
          onClick={() => setZoom((z) => Math.max(1, Math.round((z - 0.5) * 10) / 10))}>
          <Minus size={14} />
        </button>
        <button type="button" className="btn quiet sm" aria-label={pulseT("Zoom map in")}
          onClick={() => setZoom((z) => Math.min(3, Math.round((z + 0.5) * 10) / 10))}>
          <Plus size={14} />
        </button>
      </div>
      <div style={{ overflow: "auto" }}>
        <svg role="img" aria-label={pulseT("Country map")}
          viewBox={`0 0 ${width} ${height}`}
          style={{ display: "block", width: `${zoom * 100}%`, height: "auto", maxWidth: "none" }}>
          {Object.entries(TILES).map(([code, [col, row]]) => {
            const value = values.get(code) || 0;
            const strength = value ? 0.25 + 0.75 * (value / max) : 0;
            return (
              <g key={code}
                onMouseEnter={() => setHover(`${code}: ${formatNumber(value)} pageviews`)}
                onMouseLeave={() => setHover("")}>
                <rect x={col * tile + 1} y={row * tile + 1} width={tile - 2} height={tile - 2} rx={4}
                  style={{ fill: value ? `color-mix(in srgb, var(--chart-primary) ${Math.round(strength * 100)}%, transparent)` : "var(--sunken)" }}
                  stroke="var(--border)" />
                <text x={col * tile + tile / 2} y={row * tile + tile / 2 + 3}
                  textAnchor="middle" fontSize={8}
                  fill={value && strength > 0.55 ? "#fff" : "var(--muted)"}>
                  {code}
                </text>
                <title>{pulseT("{0}: {1} pageviews", [code, formatNumber(value)])}</title>
              </g>
            );
          })}
        </svg>
      </div>
      <p className="sr-only">
         {pulseT("Top countries by pageviews:")} {[...rows].sort((a, b) => b.y - a.y).slice(0, 10)
          .map((row) => `${row.x} ${formatNumber(row.y)}`).join(", ") || pulseT("none yet")}.
      </p>
      {unmapped.length > 0 && (
        <p className="muted small" style={{ marginBottom: 0 }}>
           {pulseT("Also seen:")} {unmapped.map((row) => `${row.x} (${formatNumber(row.y)})`).join(", ")}
        </p>
      )}
    </div>
  );
}
