"use client";
import { createContext, useContext, useEffect, useState } from "react";

export const locales = ["en", "hi", "es", "fr", "de", "pt", "ja"] as const;
export type Locale = (typeof locales)[number];
export const localeNames: Record<Locale, string> = {
  en: "English", hi: "Hindi", es: "Espanol", fr: "Francais", de: "Deutsch", pt: "Portugues", ja: "Japanese",
};

// Shell and common strings, keyed by the English label. Screens beyond the
// shell fall back to English until their strings are added here.
export const dictionaries: Record<Locale, Record<string, string>> = {
  en: {},
  hi: { Dashboard: "डैशबोर्ड", Websites: "वेबसाइट", Settings: "सेटिंग", Teams: "टीम", Overview: "अवलोकन", Events: "इवेंट", Sessions: "सेशन", Goals: "लक्ष्य", "Log out": "लॉग आउट", Back: "वापस", Admin: "एडमिन", Users: "उपयोगकर्ता", Security: "सुरक्षा", Profile: "प्रोफ़ाइल", Preferences: "पसंद", Boards: "बोर्ड", Links: "लिंक", Language: "भाषा" },
  es: { Dashboard: "Panel", Websites: "Sitios web", Settings: "Ajustes", Teams: "Equipos", Overview: "Resumen", Events: "Eventos", Sessions: "Sesiones", Goals: "Objetivos", "Log out": "Cerrar sesion", Back: "Atras", Admin: "Admin", Users: "Usuarios", Security: "Seguridad", Profile: "Perfil", Preferences: "Preferencias", Boards: "Tableros", Links: "Enlaces", Language: "Idioma" },
  fr: { Dashboard: "Tableau de bord", Websites: "Sites web", Settings: "Parametres", Teams: "Equipes", Overview: "Apercu", Events: "Evenements", Sessions: "Sessions", Goals: "Objectifs", "Log out": "Se deconnecter", Back: "Retour", Admin: "Admin", Users: "Utilisateurs", Security: "Securite", Profile: "Profil", Preferences: "Preferences", Boards: "Tableaux", Links: "Liens", Language: "Langue" },
  de: { Dashboard: "Dashboard", Websites: "Websites", Settings: "Einstellungen", Teams: "Teams", Overview: "Uebersicht", Events: "Ereignisse", Sessions: "Sitzungen", Goals: "Ziele", "Log out": "Abmelden", Back: "Zurueck", Admin: "Admin", Users: "Benutzer", Security: "Sicherheit", Profile: "Profil", Preferences: "Einstellungen", Boards: "Boards", Links: "Links", Language: "Sprache" },
  pt: { Dashboard: "Painel", Websites: "Sites", Settings: "Definicoes", Teams: "Equipas", Overview: "Visao geral", Events: "Eventos", Sessions: "Sessoes", Goals: "Objetivos", "Log out": "Terminar sessao", Back: "Voltar", Admin: "Admin", Users: "Utilizadores", Security: "Seguranca", Profile: "Perfil", Preferences: "Preferencias", Boards: "Quadros", Links: "Links", Language: "Idioma" },
  ja: { Dashboard: "ダッシュボード", Websites: "ウェブサイト", Settings: "設定", Teams: "チーム", Overview: "概要", Events: "イベント", Sessions: "セッション", Goals: "目標", "Log out": "ログアウト", Back: "戻る", Admin: "管理", Users: "ユーザー", Security: "セキュリティ", Profile: "プロフィール", Preferences: "環境設定", Boards: "ボード", Links: "リンク", Language: "言語" },
};

const LanguageContext = createContext<{ locale: Locale; setLocale: (l: Locale) => void; t: (s: string) => string }>({
  locale: "en", setLocale: () => undefined, t: (s) => s,
});

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("en");
  useEffect(() => {
    const saved = window.localStorage.getItem("pulse-language");
    if (saved && (locales as readonly string[]).includes(saved)) setLocaleState(saved as Locale);
  }, []);
  const setLocale = (next: Locale) => {
    setLocaleState(next);
    window.localStorage.setItem("pulse-language", next);
    document.documentElement.lang = next;
  };
  const t = (text: string) => dictionaries[locale][text] ?? text;
  return <LanguageContext.Provider value={{ locale, setLocale, t }}>{children}</LanguageContext.Provider>;
}

export function useLanguage() { return useContext(LanguageContext); }
export function useT() { return useContext(LanguageContext).t; }

export function LanguagePicker() {
  const { locale, setLocale, t } = useLanguage();
  const [open, setOpen] = useState(false);
  return (
    <span className="lang-picker" style={{ position: "relative" }}>
      <button type="button" className="btn quiet sm" aria-haspopup="listbox" aria-expanded={open} aria-label={t("Language")} onClick={() => setOpen(!open)}>
        <span className="lang-label">{t("Language")}: </span>{localeNames[locale]}
      </button>
      {open && (
        <span role="listbox" style={{ position: "absolute", right: 0, top: "110%", zIndex: 50, background: "var(--surface, #fff)", border: "1px solid #ccc", borderRadius: 8, padding: 4, display: "block", minWidth: 160 }}>
          {locales.map((code) => (
            <button key={code} type="button" role="option" aria-selected={code === locale}
              style={{ display: "block", width: "100%", textAlign: "left", padding: "6px 10px", background: code === locale ? "#eee" : "transparent", border: 0, cursor: "pointer" }}
              onClick={() => { setLocale(code); setOpen(false); }}>
              {localeNames[code]}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}
