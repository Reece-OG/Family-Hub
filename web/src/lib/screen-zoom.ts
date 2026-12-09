// v5.2.1 — whole-app "screen size" (CSS zoom on <html>), per device.
//
// Big wall screens and 4K monitors run the browser at 100%, so a layout
// designed around ~1920 px comes out tiny. Auto scales the whole app with
// the window width — 1920 px wide = 100%, 2560 ≈ 133%, 3840 = 200% — and
// never goes below 100%, so phones, tablets and normal laptops don't change.
//
// Stored like the theme preset: kiosk → LocalDevice.screenZoom, browser →
// `fh_zoom` cookie, so the server can stamp it on <html> and the inline
// ThemeScript applies it before first paint.

export const ZOOM_COOKIE = "fh_zoom";
export const AUTO_ZOOM_BASE_WIDTH = 1920;
export const AUTO_ZOOM_MAX = 2.5;

export const SCREEN_ZOOM_OPTIONS: { id: string; label: string }[] = [
  { id: "auto", label: "Auto" },
  { id: "1", label: "100%" },
  { id: "1.25", label: "125%" },
  { id: "1.5", label: "150%" },
  { id: "1.75", label: "175%" },
  { id: "2", label: "200%" },
  { id: "2.5", label: "250%" },
];

export function isScreenZoom(v: unknown): v is string {
  return typeof v === "string" && SCREEN_ZOOM_OPTIONS.some((o) => o.id === v);
}

export function autoZoomFor(width: number): number {
  const raw = width / AUTO_ZOOM_BASE_WIDTH;
  // Round to 5% steps so small window drags don't constantly re-layout.
  return Math.min(AUTO_ZOOM_MAX, Math.max(1, Math.round(raw * 20) / 20));
}

export function resolveZoom(setting: string, width: number): number {
  if (setting === "auto" || !isScreenZoom(setting)) return autoZoomFor(width);
  return Number(setting);
}

/** Apply a zoom setting to <html> (client only). Returns the factor used. */
export function applyScreenZoom(setting: string): number {
  const z = resolveZoom(setting, window.innerWidth);
  const el = document.documentElement;
  el.dataset.screenZoom = setting;
  el.style.setProperty("zoom", String(z));
  el.style.setProperty("--app-zoom", String(z));
  // Layout that measures the viewport (calendar fill) re-measures on this.
  window.dispatchEvent(new Event("familyhub:zoom"));
  return z;
}

export function currentAppZoom(): number {
  if (typeof document === "undefined") return 1;
  const v = parseFloat(document.documentElement.style.getPropertyValue("--app-zoom"));
  return Number.isFinite(v) && v > 0 ? v : 1;
}
