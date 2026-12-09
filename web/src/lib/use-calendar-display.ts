"use client";

// v5.1.0 — resolves and saves this device's calendar display prefs.
//
//   • Kiosk session  → stored on the LocalDevice row via /api/me/device-config
//                      (so a parent can also change it from Local Devices).
//   • Email session  → stored in this browser's localStorage.
//
// Every mounted instance stays in sync through a window event, so changing
// the size from the calendar toolbar popover and from the Settings card
// agree with each other without a reload.

import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_CALENDAR_DISPLAY,
  normaliseCalendarDisplay,
  type CalendarDisplay,
} from "./calendar-display";

const STORAGE_KEY = "familyhub.calendarDisplay.v1";
const SYNC_EVENT = "familyhub:calendar-display";

export type CalendarDisplaySource = "device" | "browser";

function readLocal(): CalendarDisplay {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return normaliseCalendarDisplay(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...DEFAULT_CALENDAR_DISPLAY };
  }
}

function writeLocal(v: CalendarDisplay) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(v));
  } catch {
    // Private mode / storage disabled — the change still applies for this
    // page view, it just won't survive a reload.
  }
}

export function useCalendarDisplay() {
  const [display, setDisplay] = useState<CalendarDisplay>(DEFAULT_CALENDAR_DISPLAY);
  const [source, setSource] = useState<CalendarDisplaySource>("browser");
  const [deviceName, setDeviceName] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sourceRef = useRef<CalendarDisplaySource>("browser");
  // Mirror of `display` so save() can compute the merged value
  // synchronously (a setState updater may run later under batching).
  const displayRef = useRef<CalendarDisplay>(DEFAULT_CALENDAR_DISPLAY);
  displayRef.current = display;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch("/api/me/device-config", { cache: "no-store" });
        const j = r.ok ? await r.json() : { device: null };
        if (cancelled) return;
        if (j.device) {
          sourceRef.current = "device";
          setSource("device");
          setDeviceName(j.device.name ?? null);
          setDisplay(normaliseCalendarDisplay(j.device.calendarDisplay));
        } else {
          sourceRef.current = "browser";
          setSource("browser");
          setDisplay(readLocal());
        }
      } catch {
        if (cancelled) return;
        setDisplay(readLocal());
      } finally {
        if (!cancelled) setReady(true);
      }
    })();

    const onSync = (e: Event) => {
      const detail = (e as CustomEvent<CalendarDisplay>).detail;
      if (detail) setDisplay(normaliseCalendarDisplay(detail));
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && sourceRef.current === "browser") {
        setDisplay(readLocal());
      }
    };
    window.addEventListener(SYNC_EVENT, onSync);
    window.addEventListener("storage", onStorage);
    return () => {
      cancelled = true;
      window.removeEventListener(SYNC_EVENT, onSync);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const save = useCallback(async (patch: Partial<CalendarDisplay>) => {
    setError(null);
    const next = normaliseCalendarDisplay({ ...displayRef.current, ...patch });
    displayRef.current = next;
    setDisplay(next);
    window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail: next }));

    if (sourceRef.current === "browser") {
      writeLocal(next);
      return;
    }
    try {
      const r = await fetch("/api/me/device-config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ calendarDisplay: patch }),
      });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        throw new Error(j.error || `Save failed (${r.status})`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save display settings");
    }
  }, []);

  return { display, source, deviceName, ready, error, save };
}
