import type { LanguageCode } from "../types/domain";
import { getLocaleForLanguage } from "../i18n";

export const INCOMPLETE_OR_NA = "Información incompleta o N/A";

export function createEntityId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Returns the trimmed string value or the standard incomplete/missing fallback
 * whenever Supabase data does not capture a usable value.
 */
export function orNA(value: unknown): string {
  if (value === null || value === undefined) return INCOMPLETE_OR_NA;
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : INCOMPLETE_OR_NA;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : INCOMPLETE_OR_NA;
  }
  return String(value);
}

export function isIncompleteOrNA(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length === 0 || trimmed === INCOMPLETE_OR_NA;
  }
  return false;
}

export function formatMoney(cents: number, lang: LanguageCode = "en", currency = "USD"): string {
  const safeCents = Number.isFinite(cents) ? Math.round(cents) : 0;
  const amount = safeCents / 100;
  const locale = getLocaleForLanguage(lang);
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: currency || "USD",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    const sign = safeCents < 0 ? "-" : "";
    return `${sign}$${Math.abs(amount).toFixed(2)}`;
  }
}

export function centsToInput(cents: number): string {
  const safe = Number.isFinite(cents) ? Math.round(cents) : 0;
  return (safe / 100).toFixed(2);
}

export function parseCents(raw: string | number | null | undefined): number {
  if (raw === null || raw === undefined) return 0;
  if (typeof raw === "number") return Number.isFinite(raw) ? Math.round(raw * 100) : 0;
  const cleaned = String(raw).replace(/[^0-9.\-]/g, "").trim();
  if (!cleaned || cleaned === "-" || cleaned === ".") return 0;
  const num = Number.parseFloat(cleaned);
  return Number.isFinite(num) ? Math.round(num * 100) : 0;
}

export function parseStrictInt(raw: string | number | null | undefined, fallback = 0): number {
  if (typeof raw === "number") return Number.isFinite(raw) ? Math.trunc(raw) : fallback;
  if (raw === null || raw === undefined) return fallback;
  const n = Number.parseInt(String(raw).trim(), 10);
  return Number.isFinite(n) ? n : fallback;
}

export function todayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addDaysISO(isoDate: string, days: number): string {
  const parts = String(isoDate || todayISO()).slice(0, 10).split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return todayISO();
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + Math.trunc(days)));
  return dt.toISOString().slice(0, 10);
}

export function daysBetweenISO(startISO: string, endISO: string = todayISO()): number {
  const s = Date.parse(`${String(startISO).slice(0, 10)}T00:00:00Z`);
  const e = Date.parse(`${String(endISO).slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(s) || !Number.isFinite(e)) return 0;
  return Math.round((e - s) / 86400000);
}

export function nextBusinessDayISO(fromISO: string = todayISO(), deliveryDays: number[] = [1, 2, 3, 4, 5]): string {
  const allowed = deliveryDays.length ? deliveryDays : [1, 2, 3, 4, 5];
  for (let offset = 1; offset <= 14; offset++) {
    const candidate = addDaysISO(fromISO, offset);
    const parts = candidate.split("-").map(Number);
    const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    const jsDay = dt.getUTCDay(); // 0 = Sun, 1 = Mon ... 6 = Sat
    const isoDay = jsDay === 0 ? 7 : jsDay;
    if (allowed.includes(isoDay) || allowed.includes(jsDay)) return candidate;
  }
  return addDaysISO(fromISO, 1);
}

export function formatDateShort(iso: string | null | undefined, lang: LanguageCode = "en"): string {
  if (!iso) return INCOMPLETE_OR_NA;
  const parsed = Date.parse(iso.length === 10 ? `${iso}T12:00:00` : iso);
  if (!Number.isFinite(parsed)) return INCOMPLETE_OR_NA;
  try {
    return new Intl.DateTimeFormat(getLocaleForLanguage(lang), {
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(new Date(parsed));
  } catch {
    return iso.slice(0, 10);
  }
}

export function formatDateTime(iso: string | null | undefined, lang: LanguageCode = "en"): string {
  if (!iso) return INCOMPLETE_OR_NA;
  const parsed = Date.parse(iso.length === 10 ? `${iso}T12:00:00` : iso);
  if (!Number.isFinite(parsed)) return INCOMPLETE_OR_NA;
  try {
    return new Intl.DateTimeFormat(getLocaleForLanguage(lang), {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(parsed));
  } catch {
    return iso.slice(0, 16).replace("T", " ");
  }
}

export function normalizeSearchText(raw: string | null | undefined): string {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

export function matchesSearchQuery(haystack: string, query: string): boolean {
  const needle = normalizeSearchText(query);
  if (!needle) return true;
  const normHaystack = normalizeSearchText(haystack);
  return needle.split(/\s+/).every((token) => normHaystack.includes(token));
}

export function zeroPad(n: number | string, width = 4): string {
  const digits = String(n ?? "").trim();
  return digits.padStart(width, "0");
}

export function slugify(value: string): string {
  return normalizeSearchText(value)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function formatPhone(phone: string | null | undefined): string {
  const raw = String(phone || "").trim();
  if (!raw) return INCOMPLETE_OR_NA;
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) {
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  if (digits.length === 11 && digits.startsWith("1")) {
    return `+1 (${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
  }
  return raw;
}

/**
 * Escapes CSV cell values against RFC-4180 delimiters and OWASP formula injection.
 */
export function csvEscapeCell(val: unknown): string {
  let str = val === null || val === undefined ? "" : String(val);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function csvStringify(headers: string[], rows: unknown[][]): string {
  const lines = [headers.map(csvEscapeCell).join(",")];
  for (const row of rows) {
    lines.push(row.map(csvEscapeCell).join(","));
  }
  return "\uFEFF" + lines.join("\r\n");
}

export function csvParse(text: string): string[][] {
  const clean = String(text || "").replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\r" && next === "\n") {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = "";
      i++;
    } else if (ch === "\n" || ch === "\r") {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}
