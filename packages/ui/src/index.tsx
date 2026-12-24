"use client";
import React, { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, X } from "lucide-react";

export function Logo({ size = 30 }: { size?: number }) {
  return (
    <span aria-hidden style={{ display: "inline-flex", width: size, height: size, borderRadius: Math.round(size * 0.3), background: "linear-gradient(135deg,#4f46e5,#7c3aed)", alignItems: "center", justifyContent: "center", flex: "none" }}>
      <svg width={size * 0.66} height={size * 0.66} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M2 12h5l2.5-6 4 12 2.5-6H22" />
      </svg>
    </span>
  );
}

export function Button(props: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string; size?: string }) {
  const { variant = "", size = "", className = "", type = "button", ...rest } = props;
  return <button type={type} {...rest} className={`btn ${variant} ${size} ${className}`} />;
}

/* Built-in strings for the shared controls. The web app stores the chosen
   language under one key; these controls read it so their own labels follow
   the same choice as the rest of the interface. */
const CONTROL_STRINGS: Record<string, Record<string, string>> = {
  hi: { Close: "बंद करें", Today: "आज", "Last 24 hours": "पिछले 24 घंटे", "Last 7 days": "पिछले 7 दिन", "Last 30 days": "पिछले 30 दिन", "Last 90 days": "पिछले 90 दिन", "Last 6 months": "पिछले 6 महीने", "Last 12 months": "पिछले 12 महीने", "Custom range": "कस्टम अवधि", Cancel: "रद्द करें", Apply: "लागू करें", "No data for this range": "इस अवधि के लिए कोई डेटा नहीं", "Previous month": "पिछला महीना", "Next month": "अगला महीना", "Pick a start day": "शुरुआत का दिन चुनें", "then an end day": "फिर अंत का दिन चुनें", "No options": "कोई विकल्प नहीं" },
  es: { Close: "Cerrar", Today: "Hoy", "Last 24 hours": "Últimas 24 horas", "Last 7 days": "Últimos 7 días", "Last 30 days": "Últimos 30 días", "Last 90 days": "Últimos 90 días", "Last 6 months": "Últimos 6 meses", "Last 12 months": "Últimos 12 meses", "Custom range": "Periodo personalizado", Cancel: "Cancelar", Apply: "Aplicar", "No data for this range": "Sin datos en este periodo", "Previous month": "Mes anterior", "Next month": "Mes siguiente", "Pick a start day": "Elige un día de inicio", "then an end day": "luego un día de fin", "No options": "Sin opciones" },
  fr: { Close: "Fermer", Today: "Aujourd'hui", "Last 24 hours": "Dernières 24 heures", "Last 7 days": "7 derniers jours", "Last 30 days": "30 derniers jours", "Last 90 days": "90 derniers jours", "Last 6 months": "6 derniers mois", "Last 12 months": "12 derniers mois", "Custom range": "Période personnalisée", Cancel: "Annuler", Apply: "Appliquer", "No data for this range": "Aucune donnée pour cette période", "Previous month": "Mois précédent", "Next month": "Mois suivant", "Pick a start day": "Choisissez un jour de début", "then an end day": "puis un jour de fin", "No options": "Aucune option" },
  de: { Close: "Schließen", Today: "Heute", "Last 24 hours": "Letzte 24 Stunden", "Last 7 days": "Letzte 7 Tage", "Last 30 days": "Letzte 30 Tage", "Last 90 days": "Letzte 90 Tage", "Last 6 months": "Letzte 6 Monate", "Last 12 months": "Letzte 12 Monate", "Custom range": "Benutzerdefinierter Zeitraum", Cancel: "Abbrechen", Apply: "Anwenden", "No data for this range": "Keine Daten für diesen Zeitraum", "Previous month": "Vorheriger Monat", "Next month": "Nächster Monat", "Pick a start day": "Starttag wählen", "then an end day": "dann Endtag wählen", "No options": "Keine Optionen" },
  pt: { Close: "Fechar", Today: "Hoje", "Last 24 hours": "Últimas 24 horas", "Last 7 days": "Últimos 7 dias", "Last 30 days": "Últimos 30 dias", "Last 90 days": "Últimos 90 dias", "Last 6 months": "Últimos 6 meses", "Last 12 months": "Últimos 12 meses", "Custom range": "Período personalizado", Cancel: "Cancelar", Apply: "Aplicar", "No data for this range": "Sem dados neste período", "Previous month": "Mês anterior", "Next month": "Mês seguinte", "Pick a start day": "Escolha um dia inicial", "then an end day": "depois um dia final", "No options": "Sem opções" },
  ja: { Close: "閉じる", Today: "今日", "Last 24 hours": "過去24時間", "Last 7 days": "過去7日間", "Last 30 days": "過去30日間", "Last 90 days": "過去90日間", "Last 6 months": "過去6か月", "Last 12 months": "過去12か月", "Custom range": "カスタム期間", Cancel: "キャンセル", Apply: "適用", "No data for this range": "この期間のデータはありません", "Previous month": "前月", "Next month": "翌月", "Pick a start day": "開始日を選んでください", "then an end day": "次に終了日を選んでください", "No options": "選択肢がありません" },
};

function useControlText(): (text: string) => string {
  /* Start in English, matching the server render, then switch after
     mount. Reading localStorage during render made every non-English
     screen with a date picker throw a React hydration error. */
  const [locale, setLocale] = useState("en");
  useEffect(() => {
    const read = () => setLocale(window.localStorage.getItem("pulse-language") || "en");
    read();
    window.addEventListener("pulse-language-change", read);
    return () => window.removeEventListener("pulse-language-change", read);
  }, []);
  return (text: string) => CONTROL_STRINGS[locale]?.[text] ?? text;
}

/* Flips a picker menu to the other side when it would run past the
   right edge of the screen (desktop and tablet widths; phones use the
   centered sheet in CSS). */
function useMenuFlip(open: boolean) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [flipped, setFlipped] = useState(false);
  useEffect(() => {
    if (!open) { setFlipped(false); return; }
    const menu = menuRef.current;
    if (!menu || window.innerWidth <= 820) return;
    const rect = menu.getBoundingClientRect();
    if (rect.right > window.innerWidth - 8) setFlipped(true);
    else if (rect.left < 8) setFlipped(false);
  }, [open]);
  return { menuRef, flipped };
}

export type PickerOption = { value: string; label: string };

export function CustomSelect({ value, options, onChange, label, align = "left", minWidth }: {
  value: string; options: PickerOption[]; onChange: (v: string) => void; label?: string; align?: "left" | "right"; minWidth?: number;
}) {
  const t = useControlText();
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const typeahead = useRef<{ text: string; at: number }>({ text: "", at: 0 });
  const current = options.find((o) => o.value === value);
  const selectedIndex = Math.max(0, options.findIndex((o) => o.value === value));
  const { menuRef, flipped } = useMenuFlip(open);

  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const openMenu = (index: number) => {
    if (!options.length) return;
    setHighlight(Math.min(Math.max(index, 0), options.length - 1));
    setOpen(true);
  };
  const choose = (index: number) => {
    const option = options[index];
    if (!option) return;
    onChange(option.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (!options.length) {
      if (e.key === "Escape") setOpen(false);
      return;
    }
    switch (e.key) {
      case "Escape":
        if (open) { e.preventDefault(); setOpen(false); triggerRef.current?.focus(); }
        break;
      case "ArrowDown":
        e.preventDefault();
        if (!open) openMenu(selectedIndex);
        else setHighlight((h) => Math.min(h + 1, options.length - 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        if (!open) openMenu(selectedIndex);
        else setHighlight((h) => Math.max(h - 1, 0));
        break;
      case "Home":
        if (open) { e.preventDefault(); setHighlight(0); }
        break;
      case "End":
        if (open) { e.preventDefault(); setHighlight(options.length - 1); }
        break;
      case "PageDown":
        if (open) { e.preventDefault(); setHighlight((h) => Math.min(h + 10, options.length - 1)); }
        break;
      case "PageUp":
        if (open) { e.preventDefault(); setHighlight((h) => Math.max(h - 10, 0)); }
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        if (open) choose(highlight);
        else openMenu(selectedIndex);
        break;
      case "Tab":
        setOpen(false);
        break;
      default: {
        if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
          const now = Date.now();
          const buffer = now - typeahead.current.at < 700
            ? typeahead.current.text + e.key.toLowerCase() : e.key.toLowerCase();
          typeahead.current = { text: buffer, at: now };
          const start = open ? highlight + 1 : 0;
          const ordered = [...options.slice(start), ...options.slice(0, start)];
          const found = ordered.findIndex((o) => o.label.toLowerCase().startsWith(buffer));
          if (found >= 0) openMenu((start + found) % options.length);
        }
      }
    }
  };

  return (
    <div className="picker" ref={ref} onKeyDown={onKey}>
      <button type="button" ref={triggerRef} className="picker-trigger" style={minWidth ? { minWidth } : undefined}
        aria-haspopup="listbox" aria-expanded={open} aria-label={label}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && options.length ? `${listId}-${highlight}` : undefined}
        disabled={!options.length}
        title={!options.length ? t("No options") : undefined}
        onClick={() => { if (open) setOpen(false); else openMenu(selectedIndex); }}>
        <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", textAlign: "left", whiteSpace: "nowrap" }}>
          {current ? current.label : options.length ? value : t("No options")}
        </span>
        <ChevronDown size={16} />
      </button>
      {open && options.length > 0 && (
        <div ref={menuRef}
          className={`picker-menu ${(align === "right") !== flipped ? "right" : ""}`}
          role="listbox" id={listId} aria-label={label}>
          {options.map((o, i) => (
            <button key={`${o.value}-${i}`} id={`${listId}-${i}`} type="button" role="option"
              aria-selected={o.value === value} tabIndex={-1}
              className={`picker-item ${o.value === value ? "selected" : ""} ${i === highlight ? "highlighted" : ""}`}
              onMouseEnter={() => setHighlight(i)}
              onClick={() => choose(i)}>
              {o.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const FOCUSABLE = "a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";

/* Keeps Tab inside a dialog, focuses the first useful control on open and
   returns focus to whatever opened it. Returns a ref for the dialog box. */
export function useFocusTrap<T extends HTMLElement>(active: boolean, onEscape?: () => void) {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    if (!active) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const box = ref.current;
    const focusables = () => box
      ? [...box.querySelectorAll<HTMLElement>(FOCUSABLE)]
        .filter((el) => el.offsetParent !== null || el === document.activeElement)
      : [];
    const first = box?.querySelector<HTMLElement>("[data-autofocus]")
      || focusables().find((el) => !el.classList.contains("dialog-close"))
      || focusables()[0] || box;
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && onEscape) { e.preventDefault(); onEscape(); return; }
      if (e.key !== "Tab" || !box) return;
      const items = focusables();
      if (!items.length) { e.preventDefault(); box.focus(); return; }
      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === firstItem || !box.contains(document.activeElement))) {
        e.preventDefault(); lastItem.focus();
      } else if (!e.shiftKey && (document.activeElement === lastItem || !box.contains(document.activeElement))) {
        e.preventDefault(); firstItem.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = prevOverflow;
      if (previouslyFocused && document.contains(previouslyFocused)) previouslyFocused.focus();
    };
  }, [active, onEscape]);
  return ref;
}

export function Dialog({ title, description, onClose, children, width, dismissible = true }: {
  title: string; description?: string; onClose: () => void; children: React.ReactNode; width?: number;
  /* False for forced steps (password change, required 2FA): no close X,
     no Escape, no backdrop dismiss. */
  dismissible?: boolean;
}) {
  const t = useControlText();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const boxRef = useFocusTrap<HTMLDivElement>(true,
    dismissible ? () => closeRef.current() : undefined);
  return (
    <div className="dialog-backdrop"
      onMouseDown={(e) => { if (dismissible && e.target === e.currentTarget) onClose(); }}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title}
        ref={boxRef} tabIndex={-1}
        style={width ? { maxWidth: width } : undefined}>
        {dismissible && (
          <button type="button" className="dialog-close" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        )}
        <h2>{title}</h2>
        {description && <p className="muted small" style={{ marginTop: 0 }}>{description}</p>}
        {children}
      </div>
    </div>
  );
}

export type DateRange = { start: Date; end: Date; label: string };

const PRESETS: { value: string; label: string; days: number }[] = [
  { value: "today", label: "Today", days: 0 },
  { value: "24h", label: "Last 24 hours", days: 1 },
  { value: "7d", label: "Last 7 days", days: 7 },
  { value: "30d", label: "Last 30 days", days: 30 },
  { value: "90d", label: "Last 90 days", days: 90 },
  { value: "6month", label: "Last 6 months", days: 182 },
  { value: "12month", label: "Last 12 months", days: 365 },
];

export function presetRange(value: string): DateRange {
  const preset = PRESETS.find((p) => p.value === value) || PRESETS[3];
  const end = new Date();
  const start = new Date(end);
  if (value === "today") start.setHours(0, 0, 0, 0);
  else start.setDate(start.getDate() - preset.days);
  return { start, end, label: preset.label };
}

function monthGrid(year: number, month: number) {
  const first = new Date(year, month, 1);
  const startDay = (first.getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (Date | null)[] = [];
  for (let i = 0; i < startDay; i++) cells.push(null);
  for (let d = 1; d <= days; d++) cells.push(new Date(year, month, d));
  return cells;
}

export function DateRangePicker({ value, onChange, label }: {
  value: DateRange; onChange: (r: DateRange) => void; label?: string;
}) {
  const t = useControlText();
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(false);
  const [cursor, setCursor] = useState(() => new Date(value.end.getFullYear(), value.end.getMonth(), 1));
  const [draftStart, setDraftStart] = useState<Date | null>(null);
  const [draftEnd, setDraftEnd] = useState<Date | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const today = new Date(); today.setHours(23, 59, 59, 999);
  const atCurrentMonth = cursor.getFullYear() === today.getFullYear()
    && cursor.getMonth() >= today.getMonth();
  const { menuRef, flipped } = useMenuFlip(open);

  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) { setOpen(false); setCustom(false); } };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const closeAndRefocus = () => { setOpen(false); setCustom(false); triggerRef.current?.focus(); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" && open) { e.preventDefault(); closeAndRefocus(); }
    if (e.key === "Tab") { setOpen(false); setCustom(false); }
  };
  const pickDay = (day: Date) => {
    if (!draftStart || (draftStart && draftEnd)) { setDraftStart(day); setDraftEnd(null); return; }
    if (day < draftStart) { setDraftEnd(draftStart); setDraftStart(day); } else setDraftEnd(day);
  };
  const confirmCustom = () => {
    if (!draftStart) return;
    const end = draftEnd ? new Date(draftEnd) : new Date(draftStart);
    end.setHours(23, 59, 59, 999);
    const fmt = (d: Date) => d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
    onChange({ start: draftStart, end, label: `${fmt(draftStart)} to ${fmt(end)}` });
    closeAndRefocus();
  };
  const inDraft = (day: Date) => draftStart && draftEnd && day >= draftStart && day <= draftEnd;
  const isEdge = (day: Date) =>
    (draftStart && day.getTime() === draftStart.getTime())
    || (draftEnd && day.getTime() === draftEnd.getTime());
  const dayLabel = (day: Date) => day.toLocaleDateString(undefined,
    { weekday: "long", month: "long", day: "numeric", year: "numeric" });

  return (
    <div className="picker date-range-picker" ref={ref} onKeyDown={onKey}>
      <button type="button" ref={triggerRef} className="picker-trigger" aria-haspopup="dialog"
        aria-expanded={open} aria-label={label || t("Custom range")}
        onClick={() => {
          if (!open) setCursor(new Date(value.end.getFullYear(), value.end.getMonth(), 1));
          setOpen(!open); setCustom(false);
        }}>
        <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", textAlign: "left", whiteSpace: "nowrap" }}>{t(value.label)}</span>
        <ChevronDown size={16} />
      </button>
      {open && !custom && (
        <div ref={menuRef} className={`picker-menu ${flipped ? "" : "right"}`}
          style={{ minWidth: 200 }} role="menu" aria-label={label || t("Custom range")}>
          {PRESETS.map((p) => (
            <button key={p.value} type="button" role="menuitem"
              className={`picker-item ${value.label === p.label ? "selected" : ""}`}
              aria-current={value.label === p.label || undefined}
              onClick={() => { onChange(presetRange(p.value)); closeAndRefocus(); }}>{t(p.label)}</button>
          ))}
          <div className="picker-sep" />
          <button type="button" role="menuitem" className="picker-item"
            onClick={() => { setCustom(true); setDraftStart(null); setDraftEnd(null); }}>
            {t("Custom range")}
          </button>
        </div>
      )}
      {open && custom && (
        <div ref={menuRef} className={`picker-menu ${flipped ? "" : "right"}`}
          style={{ minWidth: "min(300px, calc(100vw - 32px))", padding: 16 }} role="dialog" aria-label={t("Custom range")}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
            <button type="button" className="btn quiet sm" aria-label={t("Previous month")}
              onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}><ChevronLeft size={16} /></button>
            <strong style={{ fontSize: 14 }}>{cursor.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</strong>
            <button type="button" className="btn quiet sm" aria-label={t("Next month")}
              disabled={atCurrentMonth}
              title={atCurrentMonth ? "Future months have no data yet" : undefined}
              onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}><ChevronRight size={16} /></button>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 2, textAlign: "center" }}>
            {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
              <span key={d} className="muted" style={{ fontSize: 12, padding: 4 }}>{d}</span>
            ))}
            {monthGrid(cursor.getFullYear(), cursor.getMonth()).map((day, i) => day ? (
              <button key={i} type="button" onClick={() => pickDay(day)}
                aria-label={dayLabel(day)} aria-pressed={Boolean(isEdge(day) || inDraft(day))}
                disabled={day > today}
                title={day > today ? "Future days have no data yet" : undefined}
                style={{
                  height: 44, border: 0, borderRadius: 10, fontSize: 14,
                  background: isEdge(day) ? "var(--primary)" : inDraft(day) ? "var(--primary-soft, rgba(79,70,229,.14))" : "transparent",
                  color: isEdge(day) ? "var(--on-primary, #fff)" : "var(--text)",
                  opacity: day > today ? 0.35 : 1,
                }}>{day.getDate()}</button>
            ) : <span key={i} />)}
          </div>
          <p className="muted small" aria-live="polite">
            {draftStart ? draftStart.toLocaleDateString() : t("Pick a start day")}
            {draftEnd ? ` - ${draftEnd.toLocaleDateString()}` : draftStart ? `, ${t("then an end day")}` : ""}
          </p>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <button type="button" className="btn outline sm" onClick={closeAndRefocus}>{t("Cancel")}</button>
            <button type="button" className="btn primary sm" disabled={!draftStart}
              title={!draftStart ? t("Pick a start day") : undefined}
              onClick={confirmCustom}>{t("Apply")}</button>
          </div>
        </div>
      )}
    </div>
  );
}

export function MetricList({ rows, emptyText, onRowClick }: {
  rows: { label: string; value: number }[]; emptyText?: string;
  onRowClick?: (label: string) => void;
}) {
  const t = useControlText();
  /* Generated labels (channels, devices, statuses) arrive in English;
     the web app registers its dictionary translator so they display in
     the chosen language. Row identity and clicks keep the raw label,
     and user content with no dictionary entry passes through. */
  const label = (text: string) =>
    (typeof window !== "undefined"
      ? (window as unknown as { __pulseTranslate?: (s: string) => string }).__pulseTranslate?.(text)
      : undefined) ?? text;
  if (!rows.length) return <div className="empty">{emptyText ?? t("No data for this range")}</div>;
  const max = Math.max(...rows.map((r) => r.value), 1);
  const total = rows.reduce((a, r) => a + r.value, 0) || 1;
  return (
    <div>
      {rows.map((row) => {
        const inner = (
          <>
            <span className="metric-bar" style={{ width: `${Math.max(2, (row.value / max) * 100)}%` }} />
            <span className="metric-label" title={label(row.label)}>{label(row.label)}</span>
            <span className="muted small">{Math.round((row.value / total) * 100)}%</span>
            <span className="metric-value">{row.value.toLocaleString(typeof window !== "undefined" ? window.localStorage.getItem("pulse-language") || undefined : undefined)}</span>
          </>
        );
        return onRowClick ? (
          <button key={row.label} type="button" className="metric-row metric-row-button"
            aria-label={label(`Filter by ${label(row.label)}`)}
            title={label(row.label)}
            onClick={() => onRowClick(row.label)}>
            {inner}
          </button>
        ) : (
          <div className="metric-row" key={row.label}>{inner}</div>
        );
      })}
    </div>
  );
}
