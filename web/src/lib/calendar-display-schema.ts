// v5.1.0 — request validation for calendar display prefs. Kept separate from
// calendar-display.ts so client bundles that only need the types/defaults
// don't pull in zod.
import { z } from "zod";
import {
  EVENTS_PER_DAY_MAX,
  EVENTS_PER_DAY_MIN,
  normaliseCalendarDisplay,
  type CalendarDisplay,
} from "./calendar-display";

// Partial: callers send only the keys they changed; mergeCalendarDisplay()
// folds them onto whatever is stored.
export const calendarDisplayPatchSchema = z.object({
  scale: z.enum(["S", "M", "L", "XL"]).optional(),
  eventsPerDay: z.number().int().min(EVENTS_PER_DAY_MIN).max(EVENTS_PER_DAY_MAX).optional(),
  hourHeight: z.number().int().min(32).max(96).optional(),
  defaultView: z.enum(["month", "week", "day"]).optional(),
});

export function mergeCalendarDisplay(
  existing: unknown,
  patch: z.infer<typeof calendarDisplayPatchSchema>,
): CalendarDisplay {
  return normaliseCalendarDisplay({ ...normaliseCalendarDisplay(existing), ...patch });
}
