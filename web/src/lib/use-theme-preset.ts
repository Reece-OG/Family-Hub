"use client";

// v5.2.0 — read/change the Bold/Pastel preset and light/dark mode for THIS
// device. Kiosk sessions save the preset on their LocalDevice row (via
// /api/me/device-config); everyone else saves it in a cookie so the server
// renders the right look on the next page load. Changes apply instantly by
// flipping <html data-theme>.

import { useCallback, useEffect, useState } from "react";
import {
  DEFAULT_THEME_PRESET,
  THEME_COOKIE,
  isThemePreset,
  type ThemePreset,
} from "./theme";

export type PresetChoice = ThemePreset | "default";
export type ModeChoice = "auto" | "light" | "dark";

const MODE_KEY = "familyhub-theme"; // shared with ThemeScript / ThemeToggle

function readCookie(name: string): string | null {
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}

function familyDefault(): ThemePreset {
  const v = document.documentElement.dataset.themeDefault;
  return isThemePreset(v) ? v : DEFAULT_THEME_PRESET;
}

export function applyPreset(p: ThemePreset) {
  document.documentElement.dataset.theme = p;
}

function applyMode(m: ModeChoice) {
  const dark =
    m === "dark" ||
    (m === "auto" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

export function useThemePreset() {
  const [choice, setChoice] = useState<PresetChoice>("default");
  const [mode, setModeState] = useState<ModeChoice>("auto");
  const [isDevice, setIsDevice] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const m = window.localStorage.getItem(MODE_KEY);
      setModeState(m === "light" || m === "dark" ? m : "auto");
    } catch {
      /* ignore */
    }
    (async () => {
      try {
        const r = await fetch("/api/me/device-config", { cache: "no-store" });
        const j = r.ok ? await r.json() : { device: null };
        if (j.device) {
          setIsDevice(true);
          setChoice(isThemePreset(j.device.themePreset) ? j.device.themePreset : "default");
        } else {
          const c = readCookie(THEME_COOKIE);
          setChoice(isThemePreset(c) ? c : "default");
        }
      } catch {
        const c = readCookie(THEME_COOKIE);
        setChoice(isThemePreset(c) ? c : "default");
      } finally {
        setReady(true);
      }
    })();
  }, []);

  const choosePreset = useCallback(
    async (next: PresetChoice) => {
      setError(null);
      setChoice(next);
      applyPreset(next === "default" ? familyDefault() : next);
      if (isDevice) {
        try {
          const r = await fetch("/api/me/device-config", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ themePreset: next === "default" ? null : next }),
          });
          if (!r.ok) throw new Error(`Save failed (${r.status})`);
        } catch (e) {
          setError(e instanceof Error ? e.message : "Could not save");
        }
        return;
      }
      document.cookie =
        next === "default"
          ? `${THEME_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`
          : `${THEME_COOKIE}=${next}; Max-Age=${60 * 60 * 24 * 400}; Path=/; SameSite=Lax`;
    },
    [isDevice],
  );

  const chooseMode = useCallback((next: ModeChoice) => {
    setModeState(next);
    try {
      if (next === "auto") window.localStorage.removeItem(MODE_KEY);
      else window.localStorage.setItem(MODE_KEY, next);
    } catch {
      /* ignore */
    }
    applyMode(next);
  }, []);

  return { choice, mode, isDevice, ready, error, choosePreset, chooseMode, familyDefault };
}
