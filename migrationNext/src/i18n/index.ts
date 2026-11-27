import { enDictionary } from "./en";
import { esDictionary } from "./es";
import type { LanguageCode } from "../types/domain";

export const LANGUAGE_STORAGE_KEY = "routero:language";
export const LEGACY_LANGUAGE_STORAGE_KEY = "routero:idioma";
export const DEFAULT_LANGUAGE: LanguageCode = "en";

const dictionaries: Record<LanguageCode, Record<string, string>> = {
  en: enDictionary,
  es: esDictionary,
};

export const AVAILABLE_LANGUAGES: { code: LanguageCode; label: string }[] = [
  { code: "en", label: "English" },
  { code: "es", label: "Español" },
];

export function getLocaleForLanguage(lang: LanguageCode): string {
  const dict = dictionaries[lang];
  if (dict && dict._locale) return dict._locale;
  return lang === "es" ? "es-US" : "en-US";
}

export function normalizeLanguage(raw: string | null | undefined): LanguageCode {
  return raw === "es" ? "es" : "en";
}

export function readSavedLanguage(): LanguageCode {
  if (typeof window === "undefined") return DEFAULT_LANGUAGE;
  try {
    const saved =
      window.localStorage.getItem(LANGUAGE_STORAGE_KEY) ||
      window.localStorage.getItem(LEGACY_LANGUAGE_STORAGE_KEY);
    return normalizeLanguage(saved);
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

export function persistLanguage(lang: LanguageCode): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
    window.localStorage.setItem(LEGACY_LANGUAGE_STORAGE_KEY, lang);
  } catch {
    // Ignore storage quota / private browsing errors
  }
  if (typeof document !== "undefined") {
    document.documentElement.lang = lang;
  }
}

function interpolate(text: string, params?: Record<string, string | number | null | undefined>): string {
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (match, key: string) => {
    const val = params[key];
    return val === undefined || val === null ? match : String(val);
  });
}

function lookupKey(key: string, lang: LanguageCode): string | undefined {
  const current = dictionaries[lang];
  if (current && Object.prototype.hasOwnProperty.call(current, key)) {
    return current[key];
  }
  const fallback = dictionaries[DEFAULT_LANGUAGE];
  if (fallback && Object.prototype.hasOwnProperty.call(fallback, key)) {
    return fallback[key];
  }
  return undefined;
}

export function translate(
  key: string,
  lang: LanguageCode = DEFAULT_LANGUAGE,
  params?: Record<string, string | number | null | undefined>
): string {
  const raw = lookupKey(key, lang);
  return raw === undefined ? key : interpolate(raw, params);
}

export function translatePlural(
  key: string,
  count: number,
  lang: LanguageCode = DEFAULT_LANGUAGE,
  params?: Record<string, string | number | null | undefined>
): string {
  const locale = getLocaleForLanguage(lang);
  const merged: Record<string, string | number | null | undefined> = { ...(params || {}) };
  if (merged.n === undefined) {
    merged.n = formatNumber(count, lang);
  }
  let category = count === 1 ? "one" : "other";
  if (count === 0 && lookupKey(`${key}.zero`, lang) !== undefined) {
    category = "zero";
  } else if (typeof Intl !== "undefined" && Intl.PluralRules) {
    try {
      category = new Intl.PluralRules(locale).select(count);
    } catch {
      category = count === 1 ? "one" : "other";
    }
  }
  const candidate =
    lookupKey(`${key}.${category}`, lang) !== undefined
      ? `${key}.${category}`
      : lookupKey(`${key}.other`, lang) !== undefined
      ? `${key}.other`
      : key;
  return translate(candidate, lang, merged);
}

export function hasTranslationKey(key: string, lang: LanguageCode = DEFAULT_LANGUAGE): boolean {
  return lookupKey(key, lang) !== undefined;
}

export function formatNumber(
  value: number,
  lang: LanguageCode = DEFAULT_LANGUAGE,
  options?: Intl.NumberFormatOptions
): string {
  try {
    return new Intl.NumberFormat(getLocaleForLanguage(lang), options).format(value);
  } catch {
    return String(value);
  }
}

export function translateDomainValue(value: string, lang: LanguageCode = DEFAULT_LANGUAGE): string {
  if (!value) return value;
  const slug = String(value)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, "_");
  const key = `val.${slug}`;
  return hasTranslationKey(key, lang) ? translate(key, lang) : value;
}
