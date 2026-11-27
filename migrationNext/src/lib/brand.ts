import type { CompanyBrand } from "../types/domain";

export const DEFAULT_BRAND: CompanyBrand = {
  primaryColor: "#12263F",
  accentColor: "#C0520A",
  themeMode: "solid",
  logoDataUrl: null,
  logoLightDataUrl: null,
};

export function normalizeHexColor(raw: string | null | undefined, fallback: string): string {
  const s = String(raw || "").trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toUpperCase();
  }
  return fallback;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = normalizeHexColor(hex, "#12263F").slice(1);
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function channelLuminance(c: number): number {
  const srgb = c / 255;
  return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
}

export function getRelativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
}

export function getContrastRatio(hexA: string, hexB: string): number {
  const l1 = getRelativeLuminance(hexA);
  const l2 = getRelativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function getContrastingTextColor(bgHex: string): "#FFFFFF" | "#111A24" {
  const whiteContrast = getContrastRatio(bgHex, "#FFFFFF");
  const darkContrast = getContrastRatio(bgHex, "#111A24");
  return whiteContrast >= darkContrast ? "#FFFFFF" : "#111A24";
}

export function mixHexColors(hexA: string, hexB: string, weightB: number): string {
  const w = Math.max(0, Math.min(1, weightB));
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const r = Math.round(r1 * (1 - w) + r2 * w);
  const g = Math.round(g1 * (1 - w) + g2 * w);
  const b = Math.round(b1 * (1 - w) + b2 * w);
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

export function normalizeBrand(raw?: Partial<CompanyBrand> | null): CompanyBrand {
  return {
    primaryColor: normalizeHexColor(raw?.primaryColor, DEFAULT_BRAND.primaryColor),
    accentColor: normalizeHexColor(raw?.accentColor, DEFAULT_BRAND.accentColor),
    themeMode: raw?.themeMode === "gradient" ? "gradient" : "solid",
    logoDataUrl: raw?.logoDataUrl || null,
    logoLightDataUrl: raw?.logoLightDataUrl || null,
  };
}

export function getBrandCssVariables(brand: CompanyBrand): Record<string, string> {
  const primary = normalizeHexColor(brand.primaryColor, DEFAULT_BRAND.primaryColor);
  const accent = normalizeHexColor(brand.accentColor, DEFAULT_BRAND.accentColor);
  const primaryText = getContrastingTextColor(primary);
  const accentText = getContrastingTextColor(accent);
  const accentDark = mixHexColors(accent, "#000000", 0.18);
  const accentSoft = mixHexColors(accent, "#FFFFFF", 0.88);
  const barSecondary = mixHexColors(primary, accent, 0.25);

  return {
    "--bar": primary,
    "--bar-ink": primaryText,
    "--bar-grad": brand.themeMode === "gradient"
      ? `linear-gradient(135deg, ${primary} 0%, ${barSecondary} 100%)`
      : primary,
    "--brand": accent,
    "--brand-dark": accentDark,
    "--brand-ink": accentText,
    "--brand-soft": accentSoft,
  };
}
