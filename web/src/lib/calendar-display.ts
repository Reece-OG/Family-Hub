// v5.1.0 — per-device calendar display preferences.
//
// "Device" means two different things in Family Hub, so the same shape is
// stored in two places:
//
//   • Kiosk (device session) → LocalDevice.calendarDisplay (Json). Parents can
//     edit it remotely from Settings → Local Devices, and the kiosk itself can
//     tweak it from the calendar toolbar / its own Settings page.
//   • Personal browser (email session) → localStorage on that browser, so a
//     phone and a laptop belonging to the same person can differ.
//
// This module is shared by server and client: it holds the type, defaults,
// option lists and a forgiving normaliser. Anything malformed (older rows,
// hand-edited JSON, a future client writing keys we don't know) collapses
// back to defaults rather than throwing.

export type CalendarScale = "S" | "M" | "L" | "XL";
export type CalendarDefaultView = "month" | "week" | "day";

export type CalendarDisplay = {
  scale: CalendarScale;
  // Event chips shown per day in month view before "+N more".
  eventsPerDay: number;
  // Pixel height of one hour row in week/day view (before scale is applied).
  hourHeight: number;
  // View the calendar opens in on this device.
  defaultView: CalendarDefaultView;
};

export const DEFAULT_CALENDAR_DISPLAY: CalendarDisplay = {
  scale: "M",
  eventsPerDay: 3,
  hourHeight: 48,
  defaultView: "month",
};

export const CALENDAR_SCALES: { id: CalendarScale; label: string; factor: number }[] = [
  { id: "S", label: "Small", factor: 0.9 },
  { id: "M", label: "Medium", factor: 1 },
  { id: "L", label: "Large", factor: 1.15 },
  { id: "XL", label: "Extra large", factor: 1.35 },
];

export const EVENTS_PER_DAY_MIN = 1;
export const EVENTS_PER_DAY_MAX = 8;

export const HOUR_HEIGHT_OPTIONS: { px: number; label: string }[] = [
  { px: 36, label: "Compact" },
  { px: 48, label: "Normal" },
  { px: 64, label: "Roomy" },
  { px: 80, label: "Spacious" },
];

export function scaleFactor(scale: CalendarScale): number {
  return CALENDAR_SCALES.find((s) => s.id === scale)?.factor ?? 1;
}

export function normaliseCalendarDisplay(raw: unknown): CalendarDisplay {
  const out: CalendarDisplay = { ...DEFAULT_CALENDAR_DISPLAY };
  if (!raw || typeof raw !== "object") return out;
  const r = raw as Record<string, unknown>;

  if (typeof r.scale === "string" && CALENDAR_SCALES.some((s) => s.id === r.scale)) {
    out.scale = r.scale as CalendarScale;
  }
  if (typeof r.eventsPerDay === "number" && Number.isFinite(r.eventsPerDay)) {
    out.eventsPerDay = Math.min(
      EVENTS_PER_DAY_MAX,
      Math.max(EVENTS_PER_DAY_MIN, Math.round(r.eventsPerDay)),
    );
  }
  if (typeof r.hourHeight === "number" && Number.isFinite(r.hourHeight)) {
    out.hourHeight = Math.min(96, Math.max(32, Math.round(r.hourHeight)));
  }
  if (r.defaultView === "month" || r.defaultView === "week" || r.defaultView === "day") {
    out.defaultView = r.defaultView;
  }
  return out;
}
