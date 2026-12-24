"use client";
import { createContext, Fragment, useContext, useEffect, useState } from "react";
import { CustomSelect } from "@pulse/ui";
import { deepHi } from "./deep/hi";
import { deepEs } from "./deep/es";
import { deepFr } from "./deep/fr";
import { deepDe } from "./deep/de";
import { deepPt } from "./deep/pt";
import { deepJa } from "./deep/ja";
import { serverMessages } from "./server-messages";

export const locales = ["en", "hi", "es", "fr", "de", "pt", "ja"] as const;
export type Locale = (typeof locales)[number];
export const localeNames: Record<Locale, string> = {
  en: "English", hi: "हिन्दी", es: "Español", fr: "Français",
  de: "Deutsch", pt: "Português", ja: "日本語",
};

/* One storage key for language and one for time format, shared by the
   shell picker, Preferences, the share page and More tools. Older keys
   are migrated once so a choice saved by an earlier build still counts. */
export const LANGUAGE_KEY = "pulse-language";
export const TIME_FORMAT_KEY = "pulse-time-format";
export type TimeFormat = "language" | "12h" | "24h";

function migrateLegacyKeys() {
  try {
    if (!window.localStorage.getItem(LANGUAGE_KEY)) {
      const legacy = window.localStorage.getItem("pulse_language");
      if (legacy) window.localStorage.setItem(LANGUAGE_KEY, legacy);
    }
    window.localStorage.removeItem("pulse_language");
    if (!window.localStorage.getItem(TIME_FORMAT_KEY)) {
      const legacy = window.localStorage.getItem("pulse_time_format")
        || ({ "12": "12h", "24": "24h" } as Record<string, string>)[
          window.localStorage.getItem("pulse_hour_format") || ""];
      if (legacy) window.localStorage.setItem(TIME_FORMAT_KEY, legacy);
    }
    window.localStorage.removeItem("pulse_time_format");
    window.localStorage.removeItem("pulse_hour_format");
  } catch {
    /* Storage can be blocked; the defaults below still apply. */
  }
}

export function getStoredLocale(): Locale {
  if (typeof window === "undefined") return "en";
  migrateLegacyKeys();
  const saved = window.localStorage.getItem(LANGUAGE_KEY);
  if (saved && (locales as readonly string[]).includes(saved)) {
    return saved as Locale;
  }
  // No saved choice: follow the browser language when Pulse speaks it.
  const browser = (window.navigator.language || "en").split("-")[0];
  return (locales as readonly string[]).includes(browser)
    ? browser as Locale : "en";
}

export function hasStoredLocale(): boolean {
  if (typeof window === "undefined") return false;
  migrateLegacyKeys();
  const saved = window.localStorage.getItem(LANGUAGE_KEY);
  return Boolean(saved && (locales as readonly string[]).includes(saved));
}

export function getTimeFormat(): TimeFormat {
  if (typeof window === "undefined") return "language";
  migrateLegacyKeys();
  const saved = window.localStorage.getItem(TIME_FORMAT_KEY);
  return saved === "12h" || saved === "24h" ? saved : "language";
}

export function setTimeFormat(next: TimeFormat) {
  window.localStorage.setItem(TIME_FORMAT_KEY, next);
  window.dispatchEvent(new Event("pulse-time-format-change"));
}

/* Clock formatting that follows the language and time format choices.
   "Follow language" leaves hour12 to the locale. */
export function formatDateTime(
  value: string | number | Date,
  options: Intl.DateTimeFormatOptions = {},
): string {
  const format = getTimeFormat();
  return new Date(value).toLocaleString(getStoredLocale(), {
    ...options,
    ...(format === "language" ? {} : { hour12: format === "12h" }),
  });
}

export function formatTime(value: string | number | Date): string {
  const format = getTimeFormat();
  return new Date(value).toLocaleTimeString(getStoredLocale(),
    format === "language" ? {} : { hour12: format === "12h" });
}

/* Core interface strings, keyed by the English label: navigation,
   settings, common actions, empty and error states, share and sign-in.
   Deeper body copy lives in ./deep. Server messages and generated
   labels live in ./server-messages, keyed by the English text the
   server sends, so the client maps them into the chosen language.
   User content and event names stay as written; email follows the
   stored account language.
   Preferences says so. */
export const dictionaries: Record<Locale, Record<string, string>> = {
  en: {},
  hi: {
    "This share link needs a password": "इस साझा लिंक के लिए पासवर्ड चाहिए",
    "Open shared view": "साझा दृश्य खोलें",
    "Dashboard": "डैशबोर्ड",
    "Websites": "वेबसाइट",
    "Settings": "सेटिंग",
    "Teams": "टीम",
    "Overview": "अवलोकन",
    "Events": "इवेंट",
    "Sessions": "सेशन",
    "Goals": "लक्ष्य",
    "Log out": "लॉग आउट",
    "Back": "वापस",
    "Admin": "एडमिन",
    "Users": "उपयोगकर्ता",
    "Security": "सुरक्षा",
    "Profile": "प्रोफ़ाइल",
    "Preferences": "पसंद",
    "Boards": "बोर्ड",
    "Links": "लिंक",
    "Language": "भाषा",
    "API keys": "API कुंजियाँ",
    "Audit log": "ऑडिट लॉग",
    "Scheduler": "शेड्यूलर",
    "Insights": "इनसाइट",
    "Ask Pulse": "Pulse से पूछें",
    "Alerts": "अलर्ट",
    "Scheduled reports": "निर्धारित रिपोर्ट",
    "Traffic": "ट्रैफ़िक",
    "Realtime": "रीयलटाइम",
    "Live debugger": "लाइव डीबगर",
    "Compare": "तुलना",
    "Breakdown": "विभाजन",
    "Search keywords": "खोज शब्द",
    "Behavior": "व्यवहार",
    "Funnels": "फ़नल",
    "Journeys": "यात्राएँ",
    "Retention": "रिटेंशन",
    "Heatmaps": "हीटमैप",
    "Engagement": "एंगेजमेंट",
    "Replays": "रीप्ले",
    "Audience": "दर्शक",
    "Segments": "सेगमेंट",
    "Cohorts": "कोहोर्ट",
    "Monthly cohorts": "मासिक कोहोर्ट",
    "Growth": "वृद्धि",
    "Ads": "विज्ञापन",
    "Campaign links": "कैंपेन लिंक",
    "Experiments": "प्रयोग",
    "Revenue tracking": "राजस्व ट्रैकिंग",
    "Revenue": "राजस्व",
    "Attribution": "एट्रिब्यूशन",
    "Monitoring": "निगरानी",
    "Uptime": "अपटाइम",
    "Web vitals": "वेब वाइटल",
    "Performance": "प्रदर्शन",
    "Errors": "त्रुटियाँ",
    "Data quality": "डेटा गुणवत्ता",
    "Broken pages": "टूटे पेज",
    "Privacy and retention": "गोपनीयता और रिटेंशन",
    "CSV importer": "CSV आयातक",
    "Badge, status and webhooks": "बैज, स्थिति और वेबहुक",
    "Warehouse export": "वेयरहाउस निर्यात",
    "More tools": "और टूल",
    "Site settings": "साइट सेटिंग",
    "Pixels": "पिक्सेल",
    "Roll-up": "रोल-अप",
    "Compare websites": "वेबसाइटों की तुलना",
    "Custom dashboards": "कस्टम डैशबोर्ड",
    "Getting started": "शुरुआत करें",
    "Workspace": "वर्कस्पेस",
    "Operations": "संचालन",
    "Personal": "व्यक्तिगत",
    "Team context": "टीम संदर्भ",
    "Open navigation": "नेविगेशन खोलें",
    "Close navigation": "नेविगेशन बंद करें",
    "Save": "सहेजें",
    "Cancel": "रद्द करें",
    "Delete": "हटाएँ",
    "Edit": "बदलें",
    "Create": "बनाएँ",
    "Add": "जोड़ें",
    "Remove": "निकालें",
    "Search": "खोजें",
    "Close": "बंद करें",
    "Copy": "कॉपी करें",
    "Copied": "कॉपी हो गया",
    "Retry": "फिर कोशिश करें",
    "Loading": "लोड हो रहा है",
    "Done": "हो गया",
    "Reset": "रीसेट करें",
    "Apply": "लागू करें",
    "Confirm": "पुष्टि करें",
    "Yes": "हाँ",
    "No": "नहीं",
    "Name": "नाम",
    "Email": "ईमेल",
    "Password": "पासवर्ड",
    "Sign in": "साइन इन करें",
    "Welcome back": "फिर से स्वागत है",
    "Sign in to see how your sites are doing.": "अपने साइटों का हाल देखने के लिए साइन इन करें।",
    "Username": "उपयोगकर्ता नाम",
    "Signing in": "साइन इन हो रहा है",
    "Sign in with Google": "Google से साइन इन करें",
    "Could not sign in": "साइन इन नहीं हो सका",
    "Pulse could not reach the server": "Pulse सर्वर तक नहीं पहुँच सका",
    "The server did not answer. Your sign-in may still be valid. Check the connection and try again.": "सर्वर ने जवाब नहीं दिया। आपका साइन-इन अभी भी मान्य हो सकता है। कनेक्शन जाँचकर फिर कोशिश करें।",
    "Today": "आज",
    "Last 24 hours": "पिछले 24 घंटे",
    "Last 7 days": "पिछले 7 दिन",
    "Last 30 days": "पिछले 30 दिन",
    "Last 90 days": "पिछले 90 दिन",
    "Last 6 months": "पिछले 6 महीने",
    "Last 12 months": "पिछले 12 महीने",
    "Custom range": "कस्टम अवधि",
    "No data for this range": "इस अवधि के लिए कोई डेटा नहीं",
    "Try again": "फिर कोशिश करें",
    "Period": "अवधि",
    "Default date range": "डिफ़ॉल्ट तिथि अवधि",
    "Timezone": "समय क्षेत्र",
    "Time format": "समय प्रारूप",
    "Follow language": "भाषा के अनुसार",
    "12 hour": "12 घंटे",
    "24 hour": "24 घंटे",
    "Theme": "थीम",
    "System": "सिस्टम",
    "Light": "हल्का",
    "Dark": "गहरा",
    "Accent colour": "एक्सेंट रंग",
    "Your timezone": "आपका समय क्षेत्र",
    "Open checklist": "चेकलिस्ट खोलें",
    "Dismiss": "खारिज करें",
    "Shared view": "साझा दृश्य",
    "Sign in to Pulse": "Pulse में साइन इन करें",
    "Loading shared view": "साझा दृश्य लोड हो रहा है",
    "Jump to a screen": "किसी स्क्रीन पर जाएँ",
    "No screen matches that.": "कोई स्क्रीन मेल नहीं खाती।",
    "Theme: system": "थीम: सिस्टम",
    "Theme: light": "थीम: हल्का",
    "Theme: dark": "थीम: गहरा",
    "Visitor profile": "आगंतुक प्रोफ़ाइल",
    "All sessions": "सभी सेशन",
    "Navigation, settings and common actions use this language. Some screens are still in English.": "नेविगेशन, सेटिंग और आम क्रियाएँ इस भाषा में हैं। कुछ स्क्रीन अभी भी अंग्रेज़ी में हैं।",
    "How Pulse looks and reads in this browser. Language is stored on your account for email. The other choices stay on this device.": "इस ब्राउज़र में Pulse कैसा दिखता और पढ़ा जाता है। भाषा ईमेल के लिए आपके खाते में रखी जाती है। बाकी विकल्प इस डिवाइस पर रहते हैं।",
    "The range analytics screens open with when the address has no range.": "जब पते में कोई अवधि न हो तो एनालिटिक्स स्क्रीन इस अवधि से खुलती हैं।",
    "Days and hours in reports are grouped in this timezone.": "रिपोर्ट में दिन और घंटे इस समय क्षेत्र में समूहित होते हैं।",
    "How clock times are written where Pulse shows them.": "Pulse जहाँ घड़ी का समय दिखाता है, वहाँ समय कैसे लिखा जाता है।",
    "Light, dark, or whatever this device is set to.": "हल्का, गहरा, या इस डिवाइस की सेटिंग के अनुसार।",
    "The main colour for buttons, links and charts.": "बटन, लिंक और चार्ट का मुख्य रंग।",
    "Current password": "वर्तमान पासवर्ड",
    "New password": "नया पासवर्ड",
    "Save new password": "नया पासवर्ड सहेजें",
    "Set a new password": "नया पासवर्ड बनाएँ",
    "Set up two-factor sign-in": "दो-चरणीय साइन-इन सेट करें"
  },
  es: {
    "This share link needs a password": "Este enlace compartido necesita una contraseña",
    "Open shared view": "Abrir vista compartida",
    "Dashboard": "Panel",
    "Websites": "Sitios web",
    "Settings": "Ajustes",
    "Teams": "Equipos",
    "Overview": "Resumen",
    "Events": "Eventos",
    "Sessions": "Sesiones",
    "Goals": "Objetivos",
    "Log out": "Cerrar sesión",
    "Back": "Atrás",
    "Admin": "Admin",
    "Users": "Usuarios",
    "Security": "Seguridad",
    "Profile": "Perfil",
    "Preferences": "Preferencias",
    "Boards": "Tableros",
    "Links": "Enlaces",
    "Language": "Idioma",
    "API keys": "Claves API",
    "Audit log": "Registro de auditoría",
    "Scheduler": "Programador",
    "Insights": "Análisis",
    "Ask Pulse": "Preguntar a Pulse",
    "Alerts": "Alertas",
    "Scheduled reports": "Informes programados",
    "Traffic": "Tráfico",
    "Realtime": "Tiempo real",
    "Live debugger": "Depurador en vivo",
    "Compare": "Comparar",
    "Breakdown": "Desglose",
    "Search keywords": "Palabras de búsqueda",
    "Behavior": "Comportamiento",
    "Funnels": "Embudos",
    "Journeys": "Recorridos",
    "Retention": "Retención",
    "Heatmaps": "Mapas de calor",
    "Engagement": "Interacción",
    "Replays": "Repeticiones",
    "Audience": "Audiencia",
    "Segments": "Segmentos",
    "Cohorts": "Cohortes",
    "Monthly cohorts": "Cohortes mensuales",
    "Growth": "Crecimiento",
    "Ads": "Anuncios",
    "Campaign links": "Enlaces de campaña",
    "Experiments": "Experimentos",
    "Revenue tracking": "Seguimiento de ingresos",
    "Revenue": "Ingresos",
    "Attribution": "Atribución",
    "Monitoring": "Supervisión",
    "Uptime": "Disponibilidad",
    "Web vitals": "Métricas web",
    "Performance": "Rendimiento",
    "Errors": "Errores",
    "Data quality": "Calidad de datos",
    "Broken pages": "Páginas rotas",
    "Privacy and retention": "Privacidad y retención",
    "CSV importer": "Importador CSV",
    "Badge, status and webhooks": "Insignia, estado y webhooks",
    "Warehouse export": "Exportación a almacén",
    "More tools": "Más herramientas",
    "Site settings": "Ajustes del sitio",
    "Pixels": "Píxeles",
    "Roll-up": "Resumen combinado",
    "Compare websites": "Comparar sitios web",
    "Custom dashboards": "Paneles personalizados",
    "Getting started": "Primeros pasos",
    "Workspace": "Espacio de trabajo",
    "Operations": "Operaciones",
    "Personal": "Personal",
    "Team context": "Contexto de equipo",
    "Open navigation": "Abrir navegación",
    "Close navigation": "Cerrar navegación",
    "Save": "Guardar",
    "Cancel": "Cancelar",
    "Delete": "Eliminar",
    "Edit": "Editar",
    "Create": "Crear",
    "Add": "Añadir",
    "Remove": "Quitar",
    "Search": "Buscar",
    "Close": "Cerrar",
    "Copy": "Copiar",
    "Copied": "Copiado",
    "Retry": "Reintentar",
    "Loading": "Cargando",
    "Done": "Listo",
    "Reset": "Restablecer",
    "Apply": "Aplicar",
    "Confirm": "Confirmar",
    "Yes": "Sí",
    "No": "No",
    "Name": "Nombre",
    "Email": "Correo electrónico",
    "Password": "Contraseña",
    "Sign in": "Iniciar sesión",
    "Welcome back": "Bienvenido de nuevo",
    "Sign in to see how your sites are doing.": "Inicia sesión para ver cómo van tus sitios.",
    "Username": "Nombre de usuario",
    "Signing in": "Iniciando sesión",
    "Sign in with Google": "Iniciar sesión con Google",
    "Could not sign in": "No se pudo iniciar sesión",
    "Pulse could not reach the server": "Pulse no pudo contactar con el servidor",
    "The server did not answer. Your sign-in may still be valid. Check the connection and try again.": "El servidor no respondió. Tu sesión puede seguir siendo válida. Revisa la conexión e inténtalo de nuevo.",
    "Today": "Hoy",
    "Last 24 hours": "Últimas 24 horas",
    "Last 7 days": "Últimos 7 días",
    "Last 30 days": "Últimos 30 días",
    "Last 90 days": "Últimos 90 días",
    "Last 6 months": "Últimos 6 meses",
    "Last 12 months": "Últimos 12 meses",
    "Custom range": "Periodo personalizado",
    "No data for this range": "Sin datos en este periodo",
    "Try again": "Inténtalo de nuevo",
    "Period": "Periodo",
    "Default date range": "Periodo predeterminado",
    "Timezone": "Zona horaria",
    "Time format": "Formato de hora",
    "Follow language": "Seguir el idioma",
    "12 hour": "12 horas",
    "24 hour": "24 horas",
    "Theme": "Tema",
    "System": "Sistema",
    "Light": "Claro",
    "Dark": "Oscuro",
    "Accent colour": "Color de acento",
    "Your timezone": "Tu zona horaria",
    "Open checklist": "Abrir lista",
    "Dismiss": "Descartar",
    "Shared view": "Vista compartida",
    "Sign in to Pulse": "Iniciar sesión en Pulse",
    "Loading shared view": "Cargando vista compartida",
    "Jump to a screen": "Ir a una pantalla",
    "No screen matches that.": "Ninguna pantalla coincide.",
    "Theme: system": "Tema: sistema",
    "Theme: light": "Tema: claro",
    "Theme: dark": "Tema: oscuro",
    "Visitor profile": "Perfil del visitante",
    "All sessions": "Todas las sesiones",
    "Navigation, settings and common actions use this language. Some screens are still in English.": "La navegación, los ajustes y las acciones comunes usan este idioma. Algunas pantallas siguen en inglés.",
    "How Pulse looks and reads in this browser. Language is stored on your account for email. The other choices stay on this device.": "Cómo se ve y se lee Pulse en este navegador. El idioma se guarda en tu cuenta para el correo. Las demás opciones quedan en este dispositivo.",
    "The range analytics screens open with when the address has no range.": "El periodo con el que se abren las pantallas de análisis cuando la dirección no indica ninguno.",
    "Days and hours in reports are grouped in this timezone.": "Los días y las horas de los informes se agrupan en esta zona horaria.",
    "How clock times are written where Pulse shows them.": "Cómo se escriben las horas donde Pulse las muestra.",
    "Light, dark, or whatever this device is set to.": "Claro, oscuro o lo que tenga este dispositivo.",
    "The main colour for buttons, links and charts.": "El color principal de botones, enlaces y gráficos.",
    "Current password": "Contraseña actual",
    "New password": "Contraseña nueva",
    "Save new password": "Guardar contraseña nueva",
    "Set a new password": "Crear una contraseña nueva",
    "Set up two-factor sign-in": "Configurar inicio de sesión en dos pasos"
  },
  fr: {
    "This share link needs a password": "Ce lien partagé demande un mot de passe",
    "Open shared view": "Ouvrir la vue partagée",
    "Dashboard": "Tableau de bord",
    "Websites": "Sites web",
    "Settings": "Paramètres",
    "Teams": "Équipes",
    "Overview": "Aperçu",
    "Events": "Événements",
    "Sessions": "Sessions",
    "Goals": "Objectifs",
    "Log out": "Se déconnecter",
    "Back": "Retour",
    "Admin": "Admin",
    "Users": "Utilisateurs",
    "Security": "Sécurité",
    "Profile": "Profil",
    "Preferences": "Préférences",
    "Boards": "Tableaux",
    "Links": "Liens",
    "Language": "Langue",
    "API keys": "Clés API",
    "Audit log": "Journal d'audit",
    "Scheduler": "Planificateur",
    "Insights": "Analyses",
    "Ask Pulse": "Demander à Pulse",
    "Alerts": "Alertes",
    "Scheduled reports": "Rapports planifiés",
    "Traffic": "Trafic",
    "Realtime": "Temps réel",
    "Live debugger": "Débogueur en direct",
    "Compare": "Comparer",
    "Breakdown": "Répartition",
    "Search keywords": "Mots-clés de recherche",
    "Behavior": "Comportement",
    "Funnels": "Entonnoirs",
    "Journeys": "Parcours",
    "Retention": "Rétention",
    "Heatmaps": "Cartes de chaleur",
    "Engagement": "Engagement",
    "Replays": "Relectures",
    "Audience": "Audience",
    "Segments": "Segments",
    "Cohorts": "Cohortes",
    "Monthly cohorts": "Cohortes mensuelles",
    "Growth": "Croissance",
    "Ads": "Publicités",
    "Campaign links": "Liens de campagne",
    "Experiments": "Expériences",
    "Revenue tracking": "Suivi des revenus",
    "Revenue": "Revenus",
    "Attribution": "Attribution",
    "Monitoring": "Surveillance",
    "Uptime": "Disponibilité",
    "Web vitals": "Signaux web",
    "Performance": "Performance",
    "Errors": "Erreurs",
    "Data quality": "Qualité des données",
    "Broken pages": "Pages cassées",
    "Privacy and retention": "Confidentialité et rétention",
    "CSV importer": "Importateur CSV",
    "Badge, status and webhooks": "Badge, état et webhooks",
    "Warehouse export": "Export entrepôt",
    "More tools": "Plus d'outils",
    "Site settings": "Paramètres du site",
    "Pixels": "Pixels",
    "Roll-up": "Regroupement",
    "Compare websites": "Comparer les sites",
    "Custom dashboards": "Tableaux personnalisés",
    "Getting started": "Premiers pas",
    "Workspace": "Espace de travail",
    "Operations": "Opérations",
    "Personal": "Personnel",
    "Team context": "Contexte d'équipe",
    "Open navigation": "Ouvrir la navigation",
    "Close navigation": "Fermer la navigation",
    "Save": "Enregistrer",
    "Cancel": "Annuler",
    "Delete": "Supprimer",
    "Edit": "Modifier",
    "Create": "Créer",
    "Add": "Ajouter",
    "Remove": "Retirer",
    "Search": "Rechercher",
    "Close": "Fermer",
    "Copy": "Copier",
    "Copied": "Copié",
    "Retry": "Réessayer",
    "Loading": "Chargement",
    "Done": "Terminé",
    "Reset": "Réinitialiser",
    "Apply": "Appliquer",
    "Confirm": "Confirmer",
    "Yes": "Oui",
    "No": "Non",
    "Name": "Nom",
    "Email": "E-mail",
    "Password": "Mot de passe",
    "Sign in": "Se connecter",
    "Welcome back": "Bon retour",
    "Sign in to see how your sites are doing.": "Connectez-vous pour voir comment se portent vos sites.",
    "Username": "Nom d'utilisateur",
    "Signing in": "Connexion en cours",
    "Sign in with Google": "Se connecter avec Google",
    "Could not sign in": "Connexion impossible",
    "Pulse could not reach the server": "Pulse n'a pas pu joindre le serveur",
    "The server did not answer. Your sign-in may still be valid. Check the connection and try again.": "Le serveur n'a pas répondu. Votre session est peut-être encore valide. Vérifiez la connexion et réessayez.",
    "Today": "Aujourd'hui",
    "Last 24 hours": "Dernières 24 heures",
    "Last 7 days": "7 derniers jours",
    "Last 30 days": "30 derniers jours",
    "Last 90 days": "90 derniers jours",
    "Last 6 months": "6 derniers mois",
    "Last 12 months": "12 derniers mois",
    "Custom range": "Période personnalisée",
    "No data for this range": "Aucune donnée pour cette période",
    "Try again": "Réessayez",
    "Period": "Période",
    "Default date range": "Période par défaut",
    "Timezone": "Fuseau horaire",
    "Time format": "Format d'heure",
    "Follow language": "Suivre la langue",
    "12 hour": "12 heures",
    "24 hour": "24 heures",
    "Theme": "Thème",
    "System": "Système",
    "Light": "Clair",
    "Dark": "Sombre",
    "Accent colour": "Couleur d'accent",
    "Your timezone": "Votre fuseau horaire",
    "Open checklist": "Ouvrir la liste",
    "Dismiss": "Ignorer",
    "Shared view": "Vue partagée",
    "Sign in to Pulse": "Se connecter à Pulse",
    "Loading shared view": "Chargement de la vue partagée",
    "Jump to a screen": "Aller à un écran",
    "No screen matches that.": "Aucun écran ne correspond.",
    "Theme: system": "Thème : système",
    "Theme: light": "Thème : clair",
    "Theme: dark": "Thème : sombre",
    "Visitor profile": "Profil du visiteur",
    "All sessions": "Toutes les sessions",
    "Navigation, settings and common actions use this language. Some screens are still in English.": "La navigation, les paramètres et les actions courantes utilisent cette langue. Certains écrans restent en anglais.",
    "How Pulse looks and reads in this browser. Language is stored on your account for email. The other choices stay on this device.": "L'apparence et la lecture de Pulse dans ce navigateur. La langue est stockée sur votre compte pour les e-mails. Les autres choix restent sur cet appareil.",
    "The range analytics screens open with when the address has no range.": "La période d'ouverture des écrans d'analyse quand l'adresse n'en indique pas.",
    "Days and hours in reports are grouped in this timezone.": "Les jours et heures des rapports sont regroupés dans ce fuseau horaire.",
    "How clock times are written where Pulse shows them.": "La façon d'écrire les heures là où Pulse les affiche.",
    "Light, dark, or whatever this device is set to.": "Clair, sombre, ou le réglage de cet appareil.",
    "The main colour for buttons, links and charts.": "La couleur principale des boutons, liens et graphiques.",
    "Current password": "Mot de passe actuel",
    "New password": "Nouveau mot de passe",
    "Save new password": "Enregistrer le nouveau mot de passe",
    "Set a new password": "Choisir un nouveau mot de passe",
    "Set up two-factor sign-in": "Configurer la connexion en deux étapes"
  },
  de: {
    "This share link needs a password": "Dieser geteilte Link braucht ein Passwort",
    "Open shared view": "Geteilte Ansicht öffnen",
    "Dashboard": "Dashboard",
    "Websites": "Websites",
    "Settings": "Einstellungen",
    "Teams": "Teams",
    "Overview": "Übersicht",
    "Events": "Ereignisse",
    "Sessions": "Sitzungen",
    "Goals": "Ziele",
    "Log out": "Abmelden",
    "Back": "Zurück",
    "Admin": "Admin",
    "Users": "Benutzer",
    "Security": "Sicherheit",
    "Profile": "Profil",
    "Preferences": "Einstellungen",
    "Boards": "Boards",
    "Links": "Links",
    "Language": "Sprache",
    "API keys": "API-Schlüssel",
    "Audit log": "Audit-Protokoll",
    "Scheduler": "Zeitplaner",
    "Insights": "Einblicke",
    "Ask Pulse": "Pulse fragen",
    "Alerts": "Warnungen",
    "Scheduled reports": "Geplante Berichte",
    "Traffic": "Traffic",
    "Realtime": "Echtzeit",
    "Live debugger": "Live-Debugger",
    "Compare": "Vergleichen",
    "Breakdown": "Aufschlüsselung",
    "Search keywords": "Suchbegriffe",
    "Behavior": "Verhalten",
    "Funnels": "Trichter",
    "Journeys": "Wege",
    "Retention": "Bindung",
    "Heatmaps": "Heatmaps",
    "Engagement": "Engagement",
    "Replays": "Wiedergaben",
    "Audience": "Zielgruppe",
    "Segments": "Segmente",
    "Cohorts": "Kohorten",
    "Monthly cohorts": "Monatliche Kohorten",
    "Growth": "Wachstum",
    "Ads": "Anzeigen",
    "Campaign links": "Kampagnenlinks",
    "Experiments": "Experimente",
    "Revenue tracking": "Umsatz-Tracking",
    "Revenue": "Umsatz",
    "Attribution": "Attribution",
    "Monitoring": "Überwachung",
    "Uptime": "Verfügbarkeit",
    "Web vitals": "Web-Vitals",
    "Performance": "Leistung",
    "Errors": "Fehler",
    "Data quality": "Datenqualität",
    "Broken pages": "Defekte Seiten",
    "Privacy and retention": "Datenschutz und Aufbewahrung",
    "CSV importer": "CSV-Import",
    "Badge, status and webhooks": "Badge, Status und Webhooks",
    "Warehouse export": "Warehouse-Export",
    "More tools": "Weitere Tools",
    "Site settings": "Website-Einstellungen",
    "Pixels": "Pixel",
    "Roll-up": "Roll-up",
    "Compare websites": "Websites vergleichen",
    "Custom dashboards": "Eigene Dashboards",
    "Getting started": "Erste Schritte",
    "Workspace": "Arbeitsbereich",
    "Operations": "Betrieb",
    "Personal": "Persönlich",
    "Team context": "Teamkontext",
    "Open navigation": "Navigation öffnen",
    "Close navigation": "Navigation schließen",
    "Save": "Speichern",
    "Cancel": "Abbrechen",
    "Delete": "Löschen",
    "Edit": "Bearbeiten",
    "Create": "Erstellen",
    "Add": "Hinzufügen",
    "Remove": "Entfernen",
    "Search": "Suchen",
    "Close": "Schließen",
    "Copy": "Kopieren",
    "Copied": "Kopiert",
    "Retry": "Erneut versuchen",
    "Loading": "Lädt",
    "Done": "Fertig",
    "Reset": "Zurücksetzen",
    "Apply": "Anwenden",
    "Confirm": "Bestätigen",
    "Yes": "Ja",
    "No": "Nein",
    "Name": "Name",
    "Email": "E-Mail",
    "Password": "Passwort",
    "Sign in": "Anmelden",
    "Welcome back": "Willkommen zurück",
    "Sign in to see how your sites are doing.": "Melden Sie sich an, um zu sehen, wie Ihre Websites laufen.",
    "Username": "Benutzername",
    "Signing in": "Anmeldung läuft",
    "Sign in with Google": "Mit Google anmelden",
    "Could not sign in": "Anmeldung nicht möglich",
    "Pulse could not reach the server": "Pulse konnte den Server nicht erreichen",
    "The server did not answer. Your sign-in may still be valid. Check the connection and try again.": "Der Server hat nicht geantwortet. Ihre Sitzung ist möglicherweise noch gültig. Prüfen Sie die Verbindung und versuchen Sie es erneut.",
    "Today": "Heute",
    "Last 24 hours": "Letzte 24 Stunden",
    "Last 7 days": "Letzte 7 Tage",
    "Last 30 days": "Letzte 30 Tage",
    "Last 90 days": "Letzte 90 Tage",
    "Last 6 months": "Letzte 6 Monate",
    "Last 12 months": "Letzte 12 Monate",
    "Custom range": "Benutzerdefinierter Zeitraum",
    "No data for this range": "Keine Daten für diesen Zeitraum",
    "Try again": "Erneut versuchen",
    "Period": "Zeitraum",
    "Default date range": "Standardzeitraum",
    "Timezone": "Zeitzone",
    "Time format": "Zeitformat",
    "Follow language": "Sprache folgen",
    "12 hour": "12 Stunden",
    "24 hour": "24 Stunden",
    "Theme": "Design",
    "System": "System",
    "Light": "Hell",
    "Dark": "Dunkel",
    "Accent colour": "Akzentfarbe",
    "Your timezone": "Ihre Zeitzone",
    "Open checklist": "Checkliste öffnen",
    "Dismiss": "Verwerfen",
    "Shared view": "Geteilte Ansicht",
    "Sign in to Pulse": "Bei Pulse anmelden",
    "Loading shared view": "Geteilte Ansicht lädt",
    "Jump to a screen": "Zu einem Bildschirm springen",
    "No screen matches that.": "Kein Bildschirm passt dazu.",
    "Theme: system": "Design: System",
    "Theme: light": "Design: hell",
    "Theme: dark": "Design: dunkel",
    "Visitor profile": "Besucherprofil",
    "All sessions": "Alle Sitzungen",
    "Navigation, settings and common actions use this language. Some screens are still in English.": "Navigation, Einstellungen und häufige Aktionen nutzen diese Sprache. Manche Bildschirme sind noch auf Englisch.",
    "How Pulse looks and reads in this browser. Language is stored on your account for email. The other choices stay on this device.": "Wie Pulse in diesem Browser aussieht und gelesen wird. Die Sprache wird für E-Mails in Ihrem Konto gespeichert. Die anderen Einstellungen bleiben auf diesem Gerät.",
    "The range analytics screens open with when the address has no range.": "Der Zeitraum, mit dem Analyseseiten öffnen, wenn die Adresse keinen nennt.",
    "Days and hours in reports are grouped in this timezone.": "Tage und Stunden in Berichten werden in dieser Zeitzone gruppiert.",
    "How clock times are written where Pulse shows them.": "Wie Uhrzeiten geschrieben werden, wo Pulse sie zeigt.",
    "Light, dark, or whatever this device is set to.": "Hell, dunkel oder wie dieses Gerät eingestellt ist.",
    "The main colour for buttons, links and charts.": "Die Hauptfarbe für Schaltflächen, Links und Diagramme.",
    "Current password": "Aktuelles Passwort",
    "New password": "Neues Passwort",
    "Save new password": "Neues Passwort speichern",
    "Set a new password": "Neues Passwort festlegen",
    "Set up two-factor sign-in": "Anmeldung in zwei Schritten einrichten"
  },
  pt: {
    "This share link needs a password": "Esta ligação partilhada precisa de uma palavra-passe",
    "Open shared view": "Abrir vista partilhada",
    "Dashboard": "Painel",
    "Websites": "Sites",
    "Settings": "Definições",
    "Teams": "Equipas",
    "Overview": "Visão geral",
    "Events": "Eventos",
    "Sessions": "Sessões",
    "Goals": "Objetivos",
    "Log out": "Terminar sessão",
    "Back": "Voltar",
    "Admin": "Admin",
    "Users": "Utilizadores",
    "Security": "Segurança",
    "Profile": "Perfil",
    "Preferences": "Preferências",
    "Boards": "Quadros",
    "Links": "Ligações",
    "Language": "Idioma",
    "API keys": "Chaves API",
    "Audit log": "Registo de auditoria",
    "Scheduler": "Agendador",
    "Insights": "Análises",
    "Ask Pulse": "Perguntar ao Pulse",
    "Alerts": "Alertas",
    "Scheduled reports": "Relatórios agendados",
    "Traffic": "Tráfego",
    "Realtime": "Tempo real",
    "Live debugger": "Depurador em direto",
    "Compare": "Comparar",
    "Breakdown": "Detalhe",
    "Search keywords": "Palavras de pesquisa",
    "Behavior": "Comportamento",
    "Funnels": "Funis",
    "Journeys": "Percursos",
    "Retention": "Retenção",
    "Heatmaps": "Mapas de calor",
    "Engagement": "Interação",
    "Replays": "Repetições",
    "Audience": "Audiência",
    "Segments": "Segmentos",
    "Cohorts": "Coortes",
    "Monthly cohorts": "Coortes mensais",
    "Growth": "Crescimento",
    "Ads": "Anúncios",
    "Campaign links": "Ligações de campanha",
    "Experiments": "Experiências",
    "Revenue tracking": "Registo de receitas",
    "Revenue": "Receitas",
    "Attribution": "Atribuição",
    "Monitoring": "Monitorização",
    "Uptime": "Disponibilidade",
    "Web vitals": "Métricas web",
    "Performance": "Desempenho",
    "Errors": "Erros",
    "Data quality": "Qualidade dos dados",
    "Broken pages": "Páginas partidas",
    "Privacy and retention": "Privacidade e retenção",
    "CSV importer": "Importador CSV",
    "Badge, status and webhooks": "Emblema, estado e webhooks",
    "Warehouse export": "Exportação para armazém",
    "More tools": "Mais ferramentas",
    "Site settings": "Definições do site",
    "Pixels": "Píxeis",
    "Roll-up": "Resumo combinado",
    "Compare websites": "Comparar sites",
    "Custom dashboards": "Painéis personalizados",
    "Getting started": "Primeiros passos",
    "Workspace": "Espaço de trabalho",
    "Operations": "Operações",
    "Personal": "Pessoal",
    "Team context": "Contexto da equipa",
    "Open navigation": "Abrir navegação",
    "Close navigation": "Fechar navegação",
    "Save": "Guardar",
    "Cancel": "Cancelar",
    "Delete": "Eliminar",
    "Edit": "Editar",
    "Create": "Criar",
    "Add": "Adicionar",
    "Remove": "Remover",
    "Search": "Pesquisar",
    "Close": "Fechar",
    "Copy": "Copiar",
    "Copied": "Copiado",
    "Retry": "Tentar de novo",
    "Loading": "A carregar",
    "Done": "Concluído",
    "Reset": "Repor",
    "Apply": "Aplicar",
    "Confirm": "Confirmar",
    "Yes": "Sim",
    "No": "Não",
    "Name": "Nome",
    "Email": "E-mail",
    "Password": "Palavra-passe",
    "Sign in": "Iniciar sessão",
    "Welcome back": "Bem-vindo de volta",
    "Sign in to see how your sites are doing.": "Inicie sessão para ver como estão os seus sites.",
    "Username": "Nome de utilizador",
    "Signing in": "A iniciar sessão",
    "Sign in with Google": "Iniciar sessão com o Google",
    "Could not sign in": "Não foi possível iniciar sessão",
    "Pulse could not reach the server": "O Pulse não conseguiu contactar o servidor",
    "The server did not answer. Your sign-in may still be valid. Check the connection and try again.": "O servidor não respondeu. A sua sessão pode continuar válida. Verifique a ligação e tente novamente.",
    "Today": "Hoje",
    "Last 24 hours": "Últimas 24 horas",
    "Last 7 days": "Últimos 7 dias",
    "Last 30 days": "Últimos 30 dias",
    "Last 90 days": "Últimos 90 dias",
    "Last 6 months": "Últimos 6 meses",
    "Last 12 months": "Últimos 12 meses",
    "Custom range": "Período personalizado",
    "No data for this range": "Sem dados neste período",
    "Try again": "Tente de novo",
    "Period": "Período",
    "Default date range": "Período predefinido",
    "Timezone": "Fuso horário",
    "Time format": "Formato da hora",
    "Follow language": "Seguir o idioma",
    "12 hour": "12 horas",
    "24 hour": "24 horas",
    "Theme": "Tema",
    "System": "Sistema",
    "Light": "Claro",
    "Dark": "Escuro",
    "Accent colour": "Cor de destaque",
    "Your timezone": "O seu fuso horário",
    "Open checklist": "Abrir lista",
    "Dismiss": "Dispensar",
    "Shared view": "Vista partilhada",
    "Sign in to Pulse": "Iniciar sessão no Pulse",
    "Loading shared view": "A carregar vista partilhada",
    "Jump to a screen": "Ir para um ecrã",
    "No screen matches that.": "Nenhum ecrã corresponde.",
    "Theme: system": "Tema: sistema",
    "Theme: light": "Tema: claro",
    "Theme: dark": "Tema: escuro",
    "Visitor profile": "Perfil do visitante",
    "All sessions": "Todas as sessões",
    "Navigation, settings and common actions use this language. Some screens are still in English.": "A navegação, as definições e as ações comuns usam este idioma. Alguns ecrãs ainda estão em inglês.",
    "How Pulse looks and reads in this browser. Language is stored on your account for email. The other choices stay on this device.": "Como o Pulse aparece e se lê neste navegador. O idioma fica guardado na sua conta para os e-mails. As outras escolhas ficam neste dispositivo.",
    "The range analytics screens open with when the address has no range.": "O período com que os ecrãs de análise abrem quando o endereço não indica nenhum.",
    "Days and hours in reports are grouped in this timezone.": "Os dias e horas dos relatórios são agrupados neste fuso horário.",
    "How clock times are written where Pulse shows them.": "Como as horas são escritas onde o Pulse as mostra.",
    "Light, dark, or whatever this device is set to.": "Claro, escuro ou o que este dispositivo tiver.",
    "The main colour for buttons, links and charts.": "A cor principal de botões, ligações e gráficos.",
    "Current password": "Palavra-passe atual",
    "New password": "Nova palavra-passe",
    "Save new password": "Guardar nova palavra-passe",
    "Set a new password": "Definir uma nova palavra-passe",
    "Set up two-factor sign-in": "Configurar início de sessão em dois passos"
  },
  ja: {
    "This share link needs a password": "この共有リンクにはパスワードが必要です",
    "Open shared view": "共有ビューを開く",
    "Dashboard": "ダッシュボード",
    "Websites": "ウェブサイト",
    "Settings": "設定",
    "Teams": "チーム",
    "Overview": "概要",
    "Events": "イベント",
    "Sessions": "セッション",
    "Goals": "目標",
    "Log out": "ログアウト",
    "Back": "戻る",
    "Admin": "管理",
    "Users": "ユーザー",
    "Security": "セキュリティ",
    "Profile": "プロフィール",
    "Preferences": "環境設定",
    "Boards": "ボード",
    "Links": "リンク",
    "Language": "言語",
    "API keys": "APIキー",
    "Audit log": "監査ログ",
    "Scheduler": "スケジューラ",
    "Insights": "インサイト",
    "Ask Pulse": "Pulseに聞く",
    "Alerts": "アラート",
    "Scheduled reports": "定期レポート",
    "Traffic": "トラフィック",
    "Realtime": "リアルタイム",
    "Live debugger": "ライブデバッガー",
    "Compare": "比較",
    "Breakdown": "内訳",
    "Search keywords": "検索キーワード",
    "Behavior": "行動",
    "Funnels": "ファネル",
    "Journeys": "ジャーニー",
    "Retention": "リテンション",
    "Heatmaps": "ヒートマップ",
    "Engagement": "エンゲージメント",
    "Replays": "リプレイ",
    "Audience": "オーディエンス",
    "Segments": "セグメント",
    "Cohorts": "コホート",
    "Monthly cohorts": "月次コホート",
    "Growth": "成長",
    "Ads": "広告",
    "Campaign links": "キャンペーンリンク",
    "Experiments": "実験",
    "Revenue tracking": "売上トラッキング",
    "Revenue": "売上",
    "Attribution": "アトリビューション",
    "Monitoring": "監視",
    "Uptime": "稼働状況",
    "Web vitals": "Web Vitals",
    "Performance": "パフォーマンス",
    "Errors": "エラー",
    "Data quality": "データ品質",
    "Broken pages": "壊れたページ",
    "Privacy and retention": "プライバシーと保持",
    "CSV importer": "CSVインポーター",
    "Badge, status and webhooks": "バッジ、ステータス、Webhook",
    "Warehouse export": "ウェアハウス出力",
    "More tools": "その他のツール",
    "Site settings": "サイト設定",
    "Pixels": "ピクセル",
    "Roll-up": "ロールアップ",
    "Compare websites": "サイト比較",
    "Custom dashboards": "カスタムダッシュボード",
    "Getting started": "はじめに",
    "Workspace": "ワークスペース",
    "Operations": "運用",
    "Personal": "個人",
    "Team context": "チームの切り替え",
    "Open navigation": "ナビゲーションを開く",
    "Close navigation": "ナビゲーションを閉じる",
    "Save": "保存",
    "Cancel": "キャンセル",
    "Delete": "削除",
    "Edit": "編集",
    "Create": "作成",
    "Add": "追加",
    "Remove": "削除",
    "Search": "検索",
    "Close": "閉じる",
    "Copy": "コピー",
    "Copied": "コピーしました",
    "Retry": "再試行",
    "Loading": "読み込み中",
    "Done": "完了",
    "Reset": "リセット",
    "Apply": "適用",
    "Confirm": "確認",
    "Yes": "はい",
    "No": "いいえ",
    "Name": "名前",
    "Email": "メール",
    "Password": "パスワード",
    "Sign in": "サインイン",
    "Welcome back": "おかえりなさい",
    "Sign in to see how your sites are doing.": "サイトの状況を確認するにはサインインしてください。",
    "Username": "ユーザー名",
    "Signing in": "サインイン中",
    "Sign in with Google": "Googleでサインイン",
    "Could not sign in": "サインインできませんでした",
    "Pulse could not reach the server": "Pulseはサーバーに接続できませんでした",
    "The server did not answer. Your sign-in may still be valid. Check the connection and try again.": "サーバーが応答しませんでした。セッションはまだ有効な場合があります。接続を確認して再試行してください。",
    "Today": "今日",
    "Last 24 hours": "過去24時間",
    "Last 7 days": "過去7日間",
    "Last 30 days": "過去30日間",
    "Last 90 days": "過去90日間",
    "Last 6 months": "過去6か月",
    "Last 12 months": "過去12か月",
    "Custom range": "カスタム期間",
    "No data for this range": "この期間のデータはありません",
    "Try again": "もう一度お試しください",
    "Period": "期間",
    "Default date range": "既定の期間",
    "Timezone": "タイムゾーン",
    "Time format": "時刻形式",
    "Follow language": "言語に従う",
    "12 hour": "12時間",
    "24 hour": "24時間",
    "Theme": "テーマ",
    "System": "システム",
    "Light": "ライト",
    "Dark": "ダーク",
    "Accent colour": "アクセントカラー",
    "Your timezone": "あなたのタイムゾーン",
    "Open checklist": "チェックリストを開く",
    "Dismiss": "閉じる",
    "Shared view": "共有ビュー",
    "Sign in to Pulse": "Pulseにサインイン",
    "Loading shared view": "共有ビューを読み込み中",
    "Jump to a screen": "画面へ移動",
    "No screen matches that.": "一致する画面がありません。",
    "Theme: system": "テーマ: システム",
    "Theme: light": "テーマ: ライト",
    "Theme: dark": "テーマ: ダーク",
    "Visitor profile": "訪問者プロフィール",
    "All sessions": "すべてのセッション",
    "Navigation, settings and common actions use this language. Some screens are still in English.": "ナビゲーション、設定、よく使う操作はこの言語で表示されます。一部の画面はまだ英語です。",
    "How Pulse looks and reads in this browser. Language is stored on your account for email. The other choices stay on this device.": "このブラウザでのPulseの見た目と読み方です。言語はメール用にアカウントに保存されます。その他の選択はこのデバイスに保存されます。",
    "The range analytics screens open with when the address has no range.": "アドレスに期間がないときに分析画面が開く期間です。",
    "Days and hours in reports are grouped in this timezone.": "レポートの日と時間はこのタイムゾーンでまとめられます。",
    "How clock times are written where Pulse shows them.": "Pulseが時刻を表示するときの書き方です。",
    "Light, dark, or whatever this device is set to.": "ライト、ダーク、またはこのデバイスの設定です。",
    "The main colour for buttons, links and charts.": "ボタン、リンク、グラフの主な色です。",
    "Current password": "現在のパスワード",
    "New password": "新しいパスワード",
    "Save new password": "新しいパスワードを保存",
    "Set a new password": "新しいパスワードを設定",
    "Set up two-factor sign-in": "2段階サインインを設定"
  },
};

/* Deeper body-copy dictionaries, merged over the core strings. */
Object.assign(dictionaries.hi, deepHi);
Object.assign(dictionaries.es, deepEs);
Object.assign(dictionaries.fr, deepFr);
Object.assign(dictionaries.de, deepDe);
Object.assign(dictionaries.pt, deepPt);
Object.assign(dictionaries.ja, deepJa);
for (const code of locales) {
  if (code !== "en") Object.assign(dictionaries[code], serverMessages[code]);
}

/* Render-time translation for screens that do not call the hook.
   LanguageProvider keeps currentLocale in step and remounts the tree
   on a language change, so these calls re-evaluate in the new
   language. Placeholders use {0}, {1} and so on. */
let currentLocale: Locale = "en";
export function translate(text: string | undefined | null, vars?: Array<string | number | undefined | null>): string {
  let out = text ? (dictionaries[currentLocale][text] ?? text) : "";
  if (vars) vars.forEach((v, i) => { out = out.split(`{${i}}`).join(String(v ?? "")); });
  return out;
}

/* Server and API messages arrive in English with a stable code. The
   client maps the message text through the dictionaries, including
   templates whose values were filled in on the server, so error
   paths read in the chosen language without the server knowing it.
   Unknown messages pass through unchanged. */
const serverTemplates = Object.keys(serverMessages.de || {})
  .filter((key) => key.includes("{0}"))
  .map((key) => ({
    key,
    pattern: new RegExp("^" + key.split(/\{\d+\}/)
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("(.+?)") + "$"),
  }));
export function translateServerMessage(message: string): string {
  if (!message || currentLocale === "en") return message;
  const direct = dictionaries[currentLocale][message];
  if (direct) return direct;
  for (const { key, pattern } of serverTemplates) {
    const match = message.match(pattern);
    if (match) return translate(key, match.slice(1));
  }
  return message;
}

/* Option lists defined at module level keep English labels; this
   translates them at render time. */
export function translateOptions<T>(options: readonly T[]): T[] {
  return options.map((option) => {
    if (typeof option === "string") return translate(option) as T;
    if (option && typeof option === "object") {
      const copy: Record<string, unknown> = { ...(option as Record<string, unknown>) };
      for (const key of ["label", "title", "group", "hint", "description"]) {
        if (typeof copy[key] === "string") copy[key] = translate(copy[key] as string);
      }
      return copy as T;
    }
    return option;
  });
}

const LanguageContext = createContext<{
  locale: Locale; setLocale: (l: Locale) => void; t: (s: string) => string;
}>({ locale: "en", setLocale: () => undefined, t: (s) => s });


/* Called from the signed-in shell with the account record, so public
   pages make no account request. A saved browser choice wins and is
   stored on the account, so email follows it. With no saved choice,
   the account language applies in this browser. */
export function syncAccountLanguage(me: { id: string; language?: string | null }) {
  const account = me.language
    && (locales as readonly string[]).includes(me.language)
    ? me.language as Locale : null;
  if (hasStoredLocale()) {
    const saved = getStoredLocale();
    if (account !== saved) {
      fetch(`/api/users/${me.id}`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ language: saved }),
      }).catch(() => undefined);
    }
  } else if (account && account !== getStoredLocale()) {
    window.localStorage.setItem(LANGUAGE_KEY, account);
    document.cookie = `${LANGUAGE_KEY}=${account}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.lang = account;
    window.dispatchEvent(new Event("pulse-language-change"));
  }
}

export function LanguageProvider({ children, initialLocale = "en" }: {
  children: React.ReactNode; initialLocale?: Locale;
}) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);
  useEffect(() => {
    const saved = getStoredLocale();
    setLocaleState(saved);
    document.documentElement.lang = saved;
    document.cookie = `${LANGUAGE_KEY}=${saved}; path=/; max-age=31536000; samesite=lax`;
    const onChange = () => setLocaleState(getStoredLocale());
    window.addEventListener("pulse-language-change", onChange);
    return () => window.removeEventListener("pulse-language-change", onChange);
  }, []);
  const setLocale = (next: Locale) => {
    setLocaleState(next);
    window.localStorage.setItem(LANGUAGE_KEY, next);
    document.cookie = `${LANGUAGE_KEY}=${next}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.lang = next;
    window.dispatchEvent(new Event("pulse-language-change"));
    // Persist on the account for email. Signed-out surfaces such as a
    // shared view simply skip this.
    (async () => {
      try {
        const res = await fetch("/api/me");
        if (!res.ok) return;
        const me = await res.json().catch(() => null);
        if (!me?.id || me.language === next) return;
        await fetch(`/api/users/${me.id}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ language: next }),
        });
      } catch {
        /* The browser choice is saved either way. */
      }
    })();
  };
  currentLocale = locale;
  if (typeof window !== "undefined") {
    (window as unknown as { __pulseTranslate?: (s: string) => string })
      .__pulseTranslate = (text: string) => {
        const direct = translate(text);
        if (direct !== text) return direct;
        const templated = translateServerMessage(text);
        return templated.replace(/\{0\}/g, "");
      };
  }
  const t = (text: string) => dictionaries[locale][text] ?? text;
  return (
    <LanguageContext.Provider value={{ locale, setLocale, t }}>
      <Fragment key={locale}>{children}</Fragment>
    </LanguageContext.Provider>
  );
}

export function useLanguage() { return useContext(LanguageContext); }
export function useT() { return useContext(LanguageContext).t; }

/* Client text node for server-rendered pages (status, embed, 404). */
export function T({ text }: { text: string }) {
  const t = useT();
  return <>{t(text)}</>;
}

export function LanguagePicker() {
  const { locale, setLocale, t } = useLanguage();
  return (
    <span className="lang-picker" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <span className="lang-label muted small">{t("Language")}:</span>
      <CustomSelect label={t("Language")} value={locale} align="right"
        options={locales.map((code) => ({ value: code, label: localeNames[code] }))}
        onChange={(value) => setLocale(value as Locale)} />
    </span>
  );
}
