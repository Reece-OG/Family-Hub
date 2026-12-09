"use client";

// v5.1.0 — the four calendar display knobs, shared by:
//   • the calendar toolbar popover (this device, live preview),
//   • Settings → "Calendar display on this device",
//   • Settings → Local Devices → each kiosk (parent editing remotely).
// Purely controlled: the caller owns storage.

import {
  CALENDAR_SCALES,
  EVENTS_PER_DAY_MAX,
  EVENTS_PER_DAY_MIN,
  HOUR_HEIGHT_OPTIONS,
  type CalendarDefaultView,
  type CalendarDisplay,
} from "@/lib/calendar-display";

const VIEWS: { id: CalendarDefaultView; label: string }[] = [
  { id: "month", label: "Month" },
  { id: "week", label: "Week" },
  { id: "day", label: "Day" },
];

function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: { id: T; label: string; title?: string }[];
  value: T;
  onChange: (v: T) => void;
  ariaLabel: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="inline-flex rounded-xl border border-[rgb(var(--border))] overflow-hidden"
    >
      {options.map((o, i) => {
        const active = o.id === value;
        return (
          <button
            key={String(o.id)}
            type="button"
            role="radio"
            aria-checked={active}
            title={o.title}
            onClick={() => onChange(o.id)}
            className={`px-3 py-1.5 text-sm font-medium transition-colors ${
              i > 0 ? "border-l border-[rgb(var(--border))]" : ""
            } ${
              active
                ? "bg-brand text-on-brand"
                : "hover:bg-[rgb(var(--surface-2))]"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function CalendarDisplayControls({
  value,
  onChange,
}: {
  value: CalendarDisplay;
  onChange: (patch: Partial<CalendarDisplay>) => void;
}) {
  return (
    <div className="space-y-4">
      <div>
        <div className="text-sm font-medium mb-1.5">Calendar size</div>
        <Segmented
          ariaLabel="Calendar size"
          value={value.scale}
          onChange={(scale) => onChange({ scale })}
          options={CALENDAR_SCALES.map((s) => ({
            id: s.id,
            label: s.id,
            title: s.label,
          }))}
        />
        <div className="text-xs muted mt-1">
          Scales text and event chips on the calendar only — the rest of the
          app stays the same.
        </div>
      </div>

      <div>
        <div className="text-sm font-medium mb-1.5">Events shown per day (month view)</div>
        <div className="flex items-center gap-3">
          <input
            type="range"
            min={EVENTS_PER_DAY_MIN}
            max={EVENTS_PER_DAY_MAX}
            step={1}
            value={value.eventsPerDay}
            onChange={(e) => onChange({ eventsPerDay: Number(e.target.value) })}
            className="flex-1"
            aria-label="Events shown per day"
          />
          <span className="tabular-nums text-sm w-6 text-right">{value.eventsPerDay}</span>
        </div>
        <div className="text-xs muted mt-1">
          Anything beyond this collapses into &ldquo;+N more&rdquo;.
        </div>
      </div>

      <div>
        <div className="text-sm font-medium mb-1.5">Hour height (day view)</div>
        <Segmented
          ariaLabel="Hour height"
          value={value.hourHeight}
          onChange={(hourHeight) => onChange({ hourHeight })}
          options={HOUR_HEIGHT_OPTIONS.map((h) => ({ id: h.px, label: h.label }))}
        />
      </div>

      <div>
        <div className="text-sm font-medium mb-1.5">Open the calendar in</div>
        <Segmented
          ariaLabel="Default calendar view"
          value={value.defaultView}
          onChange={(defaultView) => onChange({ defaultView })}
          options={VIEWS}
        />
      </div>
    </div>
  );
}
