"use client";

// v5.2.1 — "Screen size" picker (whole-app zoom). Controlled; used for this
// device (Appearance card, calendar Display popover) and for kiosks edited
// remotely in Local Devices.

import { SCREEN_ZOOM_OPTIONS } from "@/lib/screen-zoom";

export function ScreenZoomPicker({
  value,
  onChange,
  hint,
}: {
  value: string;
  onChange: (v: string) => void;
  hint?: string;
}) {
  return (
    <div>
      <div className="text-sm font-medium mb-1.5">Screen size (whole app)</div>
      <div
        className="inline-flex flex-wrap rounded-xl border border-[rgb(var(--border))] overflow-hidden"
        role="radiogroup"
        aria-label="Screen size"
      >
        {SCREEN_ZOOM_OPTIONS.map((o, i) => {
          const active = o.id === value;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(o.id)}
              className={`px-3 py-1.5 text-sm font-medium ${
                i > 0 ? "border-l border-[rgb(var(--border))]" : ""
              } ${active ? "bg-brand text-on-brand" : "hover:bg-[rgb(var(--surface-2))]"}`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
      <div className="text-xs muted mt-1">
        {hint ??
          "Auto grows everything on big screens (1920 px wide = 100%, 4K = 200%) and leaves phones and laptops alone."}
      </div>
    </div>
  );
}
