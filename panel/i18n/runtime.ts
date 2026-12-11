// i18n runtime: locale list, normalize, Intl mapping, direction.
// Matches OpenChamber host locales (15): en, de, fr, nl, zh-CN, zh-TW,
// uk, es, pt-BR, ko, pl, ja, tr, ar, he. ar/he are RTL.

export type Locale =
  | "en" | "de" | "fr" | "nl"
  | "zh-CN" | "zh-TW"
  | "uk" | "es" | "pt-BR"
  | "ko" | "pl" | "ja" | "tr"
  | "ar" | "he";

export const LOCALES: readonly Locale[] = [
  "en", "de", "fr", "nl",
  "zh-CN", "zh-TW",
  "uk", "es", "pt-BR",
  "ko", "pl", "ja", "tr",
  "ar", "he",
] as const;

export const DEFAULT_LOCALE: Locale = "en";

const RTL_LOCALES: ReadonlySet<string> = new Set(["ar", "he"]);
export function isRTL(locale: string): boolean { return RTL_LOCALES.has(locale); }

const INTL_LOCALE_BY_LOCALE: Record<Locale, string> = {
  en: "en-US",
  de: "de-DE",
  fr: "fr-FR",
  nl: "nl-NL",
  "zh-CN": "zh-CN",
  "zh-TW": "zh-TW",
  uk: "uk-UA",
  es: "es-ES",
  "pt-BR": "pt-BR",
  ko: "ko-KR",
  pl: "pl-PL",
  ja: "ja-JP",
  tr: "tr-TR",
  ar: "ar-SA",
  he: "he-IL",
};

export function intlLocaleOf(locale: string): string {
  return (INTL_LOCALE_BY_LOCALE as Record<string, string>)[locale] ?? "en-US";
}

export function normalizeLocale(value: string | undefined | null): Locale {
  if (!value) return DEFAULT_LOCALE;
  const normalized = value.toLowerCase().replace(/_/g, "-");
  if (normalized === "zh-cn" || normalized === "zh-hans" || normalized.startsWith("zh-hans-")) return "zh-CN";
  if (normalized === "zh-tw" || normalized === "zh-hant" || normalized.startsWith("zh-hant-")) return "zh-TW";
  if (normalized.startsWith("zh")) return "zh-CN";
  if (normalized.startsWith("en")) return "en";
  if (normalized === "de" || normalized.startsWith("de-")) return "de";
  if (normalized === "fr" || normalized.startsWith("fr-")) return "fr";
  if (normalized === "nl" || normalized.startsWith("nl-")) return "nl";
  if (normalized === "uk" || normalized.startsWith("uk-") || normalized === "ua" || normalized.startsWith("ua-")) return "uk";
  if (normalized === "es" || normalized.startsWith("es-")) return "es";
  if (normalized === "pt" || normalized === "pt-br" || normalized.startsWith("pt-br-")) return "pt-BR";
  if (normalized === "ko" || normalized.startsWith("ko-")) return "ko";
  if (normalized === "pl" || normalized.startsWith("pl-")) return "pl";
  if (normalized === "ja" || normalized === "jp" || normalized.startsWith("ja-") || normalized.startsWith("jp-")) return "ja";
  if (normalized === "tr" || normalized.startsWith("tr-")) return "tr";
  if (normalized === "ar" || normalized.startsWith("ar-")) return "ar";
  if (normalized === "he" || normalized === "iw" || normalized.startsWith("he-") || normalized.startsWith("iw-")) return "he";
  return DEFAULT_LOCALE;
}
