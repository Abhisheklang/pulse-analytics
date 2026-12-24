"use client";
import { translate as pulseT } from "../i18n";
import { useCallback, useEffect, useState } from "react";
import { Pin, PinOff } from "lucide-react";
import { api, type Website } from "@/lib/api";

// Pins are per person: they follow your account, not the website, so
// teammates keep their own list.
export function usePinnedSites() {
  const [pinned, setPinned] = useState<string[]>([]);
  const load = useCallback(async () => {
    try {
      const data = await api<{ pinned: string[] }>("/api/me/pinned-sites");
      setPinned(data.pinned);
    } catch {
      setPinned([]);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const toggle = useCallback(async (websiteId: string) => {
    const data = await api<{ pinned: string[] }>("/api/me/pinned-sites", {
      method: "POST",
      body: JSON.stringify({ websiteId }),
    });
    setPinned(data.pinned);
    return data.pinned;
  }, []);

  return { pinned, toggle, reload: load };
}

export function PinToggle({ websiteId, pinned, onToggle }: {
  websiteId: string;
  pinned: boolean;
  onToggle: (websiteId: string) => void;
}) {
  return (
    <button className="btn quiet sm" aria-pressed={pinned}
      aria-label={pinned ? "Unpin this site" : "Pin this site"}
      title={pinned ? "Unpin this site" : "Pin this site"}
      onClick={() => onToggle(websiteId)}>
      {pinned ? <PinOff size={16} /> : <Pin size={16} />}
    </button>
  );
}

// Pinned sites first, in pin order, then the rest as they were. Lists
// that already sorted their sites keep that order for the unpinned part.
export function sortPinnedFirst<T extends { id: string }>(sites: T[], pinned: string[]): T[] {
  const rank = new Map(pinned.map((id, index) => [id, index]));
  return [...sites].sort((a, b) => {
    const aRank = rank.get(a.id);
    const bRank = rank.get(b.id);
    if (aRank !== undefined && bRank !== undefined) return aRank - bRank;
    if (aRank !== undefined) return -1;
    if (bRank !== undefined) return 1;
    return 0;
  });
}

export function PinnedSitesBar({ websites }: { websites: Website[] }) {
  const { pinned } = usePinnedSites();
  const pinnedSites = sortPinnedFirst(
    websites.filter((site) => pinned.includes(site.id)), pinned,
  );
  if (!pinnedSites.length) return null;
  return (
    <nav aria-label={pulseT("Pinned sites")} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      {pinnedSites.map((site) => (
        <a key={site.id} className="btn outline sm" href={`/websites/${site.id}`}>
          <Pin size={14} /> {site.name}
        </a>
      ))}
    </nav>
  );
}
