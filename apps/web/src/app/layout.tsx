import "./globals.css";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { LanguageProvider, type Locale } from "@/i18n";

/* Kept in step with locales in src/i18n. That module is a client
   module, so its values cannot be read from this server component. */
const LOCALES = ["en", "hi", "es", "fr", "de", "pt", "ja"];
import AppearanceBoot from "@/components/AppearanceBoot";
import { serverMessages } from "@/i18n/server-messages";

const DESCRIPTION =
  "Pulse is self-hosted, privacy-first analytics for websites, apps and products. You run it on your own server and your data stays there.";

export async function generateMetadata(): Promise<Metadata> {
  const saved = (await cookies()).get("pulse-language")?.value;
  const locale = saved && LOCALES.includes(saved) ? saved : "en";
  return {
    title: "Pulse",
    description: serverMessages[locale]?.[DESCRIPTION] ?? DESCRIPTION,
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  /* The language cookie lets the server render the same language the
     browser will hydrate with. Without it, non-English screens threw
     React hydration errors on overview and events. */
  const saved = (await cookies()).get("pulse-language")?.value;
  const locale: Locale = saved && LOCALES.includes(saved)
    ? saved as Locale : "en";
  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        {/* Saved theme and accent apply before first paint, so a dark
            screen never flashes light while the app loads. This mirrors
            applyAppearance in AccountScreens. */}
        <script dangerouslySetInnerHTML={{ __html: `(function(){try{var t=localStorage.getItem("pulse_theme")||"system";if(t!=="system")document.documentElement.dataset.theme=t;var a=localStorage.getItem("pulse_appearance")||"midnight";var o={midnight:["#4f46e5","#6366f1","#a855f7"],teal:["#0f766e","#14b8a6","#06b6d4"],amber:["#b45309","#f59e0b","#f97316"],rose:["#be123c","#f43f5e","#ec4899"]}[a];if(o){var s=document.documentElement.style;s.setProperty("--chart-primary",o[1]);s.setProperty("--chart-secondary",o[2]);if(a!=="midnight"){s.setProperty("--primary",o[0]);s.setProperty("--on-primary","#ffffff");s.setProperty("--primary-hover",o[0]);s.setProperty("--primary-soft","color-mix(in srgb, "+o[0]+" 13%, transparent)");}}}catch(e){}})();` }} />
      </head>
      <body>
        <LanguageProvider initialLocale={locale}>
          <AppearanceBoot />
          {children}
        </LanguageProvider>
      </body>
    </html>
  );
}
