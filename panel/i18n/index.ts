// i18n entry: reactive locale, t() with {var} interpolation, English fallback.
// The panel follows the host locale (onReady -> setLocale). No own picker.
import { reactive } from "vue";
import { DEFAULT_LOCALE, intlLocaleOf, isRTL, normalizeLocale, type Locale } from "./runtime";
import { dictEn } from "./en";

export type { Locale };
export { LOCALES, DEFAULT_LOCALE, normalizeLocale, isRTL } from "./runtime";

// Per-locale overrides. Each file exports a partial dict; missing keys fall
// back to English. Files are split per locale so parallel translators never
// conflict and the bundler picks new modules up automatically.
import { dictDe } from "./de";
import { dictFr } from "./fr";
import { dictNl } from "./nl";
import { dictZhCn } from "./zh-CN";
import { dictZhTw } from "./zh-TW";
import { dictUk } from "./uk";
import { dictEs } from "./es";
import { dictPtBr } from "./pt-BR";
import { dictKo } from "./ko";
import { dictPl } from "./pl";
import { dictJa } from "./ja";
import { dictTr } from "./tr";
import { dictAr } from "./ar";
import { dictHe } from "./he";

const overrides: Record<string, Record<string, string>> = {
  de: dictDe,
  fr: dictFr,
  nl: dictNl,
  "zh-CN": dictZhCn,
  "zh-TW": dictZhTw,
  uk: dictUk,
  es: dictEs,
  "pt-BR": dictPtBr,
  ko: dictKo,
  pl: dictPl,
  ja: dictJa,
  tr: dictTr,
  ar: dictAr,
  he: dictHe,
};

export const i18nState = reactive<{ locale: Locale }>({ locale: DEFAULT_LOCALE });

export function setLocale(raw: string | null | undefined) {
  const next = normalizeLocale(raw);
  if (i18nState.locale === next) {
    applyDir(next);
    return;
  }
  i18nState.locale = next;
  applyDir(next);
}

function applyDir(locale: string) {
  try {
    document.documentElement.setAttribute("lang", intlLocaleOf(locale));
    document.documentElement.dir = isRTL(locale) ? "rtl" : "ltr";
  } catch { /* keep the default locale */ }
}

export type Params = Record<string, string | number | null | undefined>;

export function t(key: string, params?: Params): string {
  // reactive read so Vue re-renders on locale change
  const loc = i18nState.locale;
  const ov = overrides[loc];
  let s = (ov?.[key]) ?? (dictEn)[key] ?? key;
  const n = params?.n;
  if (typeof n === "number" && s.includes("|")) {
    // Real plurals via Intl.PluralRules: values carry "one | other" forms and
    // the rule picks by locale (ar/he get their "one" right, the rest falls
    // back to the "other" form). Placeholders are interpolated after picking.
    const forms = s.split("|").map((p) => p.trim());
    try {
      s = (new Intl.PluralRules(intlLocaleOf(loc)).select(n) === "one" ? forms[0] : forms[forms.length - 1]) ?? s;
    } catch { s = (n === 1 ? forms[0] : forms[forms.length - 1]) ?? s; }
  }
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      s = s.replaceAll(`{${  k  }}`, String(v ?? ""));
    }
  }
  return s;
}

/** Locale-aware Intl tag for date/number formatting. */
export function intlLocale(): string {
  return intlLocaleOf(i18nState.locale);
}

/** Locale-aware string compare (replaces bare localeCompare(undefined,…)). */
export function cmp(a: string, b: string): number {
  return a.localeCompare(b, intlLocale(), { numeric: true, sensitivity: "base" });
}
