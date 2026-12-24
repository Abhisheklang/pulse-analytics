"use client";
import { translate as pulseT } from "../i18n";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useFocusTrap } from "@pulse/ui";
import { useT } from "@/i18n";

const routes: Record<string, string> = {
  d: "/dashboard", w: "/websites", b: "/boards", l: "/links", t: "/teams", s: "/settings/preferences",
};

export default function KeyboardShortcuts() {
  const t = useT();
  const router = useRouter();
  const [help, setHelp] = useState(false);
  const boxRef = useFocusTrap<HTMLDivElement>(help, () => setHelp(false));
  useEffect(() => {
    let pendingG = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "?") { setHelp((v) => !v); return; }
      if (event.key === "Escape") { setHelp(false); pendingG = false; return; }
      if (event.key === "/") {
        const search = document.querySelector<HTMLInputElement>('input[type="search"], input[placeholder*="Search" i]');
        if (search) { event.preventDefault(); search.focus(); }
        return;
      }
      if (pendingG) {
        pendingG = false;
        const href = routes[event.key.toLowerCase()];
        if (href) router.push(href);
        return;
      }
      if (event.key.toLowerCase() === "g") {
        pendingG = true;
        clearTimeout(timer);
        timer = setTimeout(() => { pendingG = false; }, 1200);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); clearTimeout(timer); };
  }, [router]);
  if (!help) return null;
  return (
    <div role="dialog" aria-modal="true" aria-label={pulseT("Keyboard shortcuts")} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.45)", zIndex: 100, display: "grid", placeItems: "center" }} onClick={() => setHelp(false)}>
      <div ref={boxRef} tabIndex={-1} style={{ background: "var(--surface)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 12, padding: 24, maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
        <h2> {pulseT("Keyboard shortcuts")} </h2>
        <p> {pulseT("g then d: Dashboard. g then w: Websites. g then b: Boards. g then l: Links. g then t: Teams. g then s: Settings.")} </p>
        <p>/ focuses search. ? opens this help. Escape closes it.</p>
        <button type="button" className="btn outline sm" onClick={() => setHelp(false)}>{t("Close")}</button>
      </div>
    </div>
  );
}
