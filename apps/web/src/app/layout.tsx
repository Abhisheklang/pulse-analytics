import "./globals.css";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { LanguageProvider, type Locale } from "@/i18n";

/* Kept in step with locales in src/i18n. That module is a client
   module, so its values cannot be read from this server component. */
const LOCALES = ["en", "hi", "es", "fr", "de", "pt", "ja"];
import AppearanceBoot from "@/components/AppearanceBoot";

export const metadata: Metadata = {
  title: "Pulse",
  description:
    "Pulse is self-hosted, privacy-first analytics for websites, apps and products. You run it on your own server and your data stays there.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  /* The language cookie lets the server render the same language the
     browser will hydrate with. Without it, non-English screens threw
     React hydration errors on overview and events. */
  const saved = (await cookies()).get("pulse-language")?.value;
  const locale: Locale = saved && LOCALES.includes(saved)
    ? saved as Locale : "en";
  return (
    <html lang={locale}>
      <body>
        <LanguageProvider initialLocale={locale}>
          <AppearanceBoot />
          {children}
        </LanguageProvider>
      </body>
    </html>
  );
}
