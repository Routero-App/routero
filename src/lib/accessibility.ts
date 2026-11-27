import type { AccessibilitySettings } from "../types/domain";

export const ACCESSIBILITY_STORAGE_KEY = "routero:a11y";
export const ACCESSIBILITY_LAST_USER_KEY = "routero:a11y:last";

export const TEXT_SCALE_STEPS: AccessibilitySettings["textScale"][] = [100, 115, 130, 150];

export function createDefaultAccessibilitySettings(): AccessibilitySettings {
  return {
    v: 1,
    textScale: 100,
    contrast: false,
    reducedMotion: false,
    largeTargets: false,
    boldText: false,
    wideSpacing: false,
    readableFont: false,
    statusBorders: false,
  };
}

export function normalizeAccessibilitySettings(
  raw: Partial<AccessibilitySettings> | null | undefined
): AccessibilitySettings {
  const base = createDefaultAccessibilitySettings();
  if (!raw || typeof raw !== "object") return base;
  const scale = Number(raw.textScale);
  if (scale === 100 || scale === 115 || scale === 130 || scale === 150) {
    base.textScale = scale;
  }
  base.contrast = raw.contrast === true;
  base.reducedMotion = raw.reducedMotion === true;
  base.largeTargets = raw.largeTargets === true;
  base.boldText = raw.boldText === true;
  base.wideSpacing = raw.wideSpacing === true;
  base.readableFont = raw.readableFont === true;
  base.statusBorders = raw.statusBorders === true;
  return base;
}

export function accessibilityStorageKeyForUser(userId: string | null): string {
  return userId ? `${ACCESSIBILITY_STORAGE_KEY}:u:${userId}` : ACCESSIBILITY_STORAGE_KEY;
}

export function applyAccessibilityAttributes(
  settings: AccessibilitySettings,
  root: HTMLElement | null = typeof document !== "undefined" ? document.documentElement : null
): void {
  if (!root) return;
  const setOrRemove = (attr: string, active: boolean | number) => {
    if (active) root.setAttribute(attr, active === true ? "1" : String(active));
    else root.removeAttribute(attr);
  };
  setOrRemove("data-a11y-texto", settings.textScale !== 100 ? settings.textScale : 0);
  setOrRemove("data-a11y-contraste", settings.contrast);
  setOrRemove("data-a11y-movimiento", settings.reducedMotion);
  setOrRemove("data-a11y-toques", settings.largeTargets);
  setOrRemove("data-a11y-negrita", settings.boldText);
  setOrRemove("data-a11y-espaciado", settings.wideSpacing);
  setOrRemove("data-a11y-fuente", settings.readableFont);
  setOrRemove("data-a11y-estados", settings.statusBorders);
}
