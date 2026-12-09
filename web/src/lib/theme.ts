// v5.2.0 — theme presets.
//
// A preset only swaps design tokens (see globals.css `[data-theme=…]`
// blocks): colours, corner radius, heading font and event-chip style. Every
// component reads those tokens, so both presets cover every screen.
//
// Resolution order (first one set wins):
//   1. Kiosk session  → LocalDevice.themePreset
//   2. Email session  → the `fh_theme` cookie in this browser
//   3. Family default → AppSettings.themePreset ("bold" out of the box)
//
// Light / dark / auto stays a separate, per-browser choice (ThemeScript).

export type ThemePreset = "bold" | "pastel";

export const THEME_PRESETS: { id: ThemePreset; label: string; blurb: string }[] = [
  { id: "bold", label: "Bold", blurb: "Vivid colours and a dark side bar — the classic look." },
  { id: "pastel", label: "Pastel", blurb: "Soft tints, warm cream and rounder corners." },
];

export const DEFAULT_THEME_PRESET: ThemePreset = "bold";

// Cookie (not localStorage) so the server can render the right preset on
// the first paint — no flash of the wrong colours.
export const THEME_COOKIE = "fh_theme";

export function isThemePreset(v: unknown): v is ThemePreset {
  return v === "bold" || v === "pastel";
}
