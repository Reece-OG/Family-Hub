"use client";

// v5.2.1 — read/change THIS device's whole-app screen size. The current
// setting is already on <html data-screen-zoom> (server-rendered), so no
// fetch is needed to show it; we only ask /api/me/device-config whether this
// is a kiosk, to know where to save.

import { useCallback, useEffect, useState } from "react";
import {
  ZOOM_COOKIE,
  applyScreenZoom,
  autoZoomFor,
  currentAppZoom,
  isScreenZoom,
} from "./screen-zoom";

export function useScreenZoom() {
  const [setting, setSetting] = useState<string>("auto");
  const [factor, setFactor] = useState(1);
  const [isDevice, setIsDevice] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const s = document.documentElement.dataset.screenZoom;
    setSetting(isScreenZoom(s) ? s : "auto");
    setFactor(currentAppZoom());
    const onZoom = () => setFactor(currentAppZoom());
    window.addEventListener("familyhub:zoom", onZoom);
    fetch("/api/me/device-config", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { device: null }))
      .then((j) => setIsDevice(Boolean(j.device)))
      .catch(() => {});
    return () => window.removeEventListener("familyhub:zoom", onZoom);
  }, []);

  const choose = useCallback(
    async (next: string) => {
      if (!isScreenZoom(next)) return;
      setError(null);
      setSetting(next);
      setFactor(applyScreenZoom(next));
      if (isDevice) {
        try {
          const r = await fetch("/api/me/device-config", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ screenZoom: next }),
          });
          if (!r.ok) throw new Error(`Save failed (${r.status})`);
        } catch (e) {
          setError(e instanceof Error ? e.message : "Could not save");
        }
        return;
      }
      document.cookie =
        next === "auto"
          ? `${ZOOM_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`
          : `${ZOOM_COOKIE}=${next}; Max-Age=${60 * 60 * 24 * 400}; Path=/; SameSite=Lax`;
    },
    [isDevice],
  );

  return { setting, factor, isDevice, error, choose, autoFactor: () => autoZoomFor(window.innerWidth) };
}
