"use client";

// v5.2.0 — dashboard hero: big live clock + date, and compact weather.
// Styled by `.fh-hero` (vivid gradient in Bold, soft wash in Pastel).

import { useEffect, useState } from "react";
import { WeatherIcon, formatTemp, useWeather } from "./WeatherWidget";

export function HeroClock({ timeZone }: { timeZone?: string }) {
  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    // Tick on the minute boundary, then every 15 s as a cheap backstop for
    // throttled timers on sleeping kiosks.
    const t = setInterval(() => setNow(new Date()), 15_000);
    const onVis = () => document.visibilityState === "visible" && setNow(new Date());
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);
  const tz = timeZone || undefined;
  return (
    <div className="min-w-0">
      <div
        className="font-head text-5xl sm:text-6xl font-extrabold leading-none tracking-tight tabular-nums"
        suppressHydrationWarning
      >
        {now.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", timeZone: tz })}
      </div>
      <div className="mt-1.5 text-base sm:text-lg font-semibold opacity-90" suppressHydrationWarning>
        {now.toLocaleDateString(undefined, {
          weekday: "long",
          day: "numeric",
          month: "long",
          timeZone: tz,
        })}
      </div>
    </div>
  );
}

export function HeroWeather() {
  const { state } = useWeather();
  if (!state || !state.enabled || !("weather" in state)) return null;
  const w = state.weather;
  const today = w.daily[0];
  const next = w.daily.slice(1, 4);
  const short = (iso: string) =>
    new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { weekday: "short" });
  return (
    <div className="flex items-center gap-4 sm:gap-6">
      <div className="flex items-center gap-3">
        <WeatherIcon icon={w.current.icon} size={44} />
        <div>
          <div className="font-head text-4xl font-extrabold leading-none">
            {formatTemp(w.current.tempC, w.units).replace(/[CF]$/, "")}
          </div>
          <div className="text-xs sm:text-sm opacity-85 mt-1">
            {w.current.conditionLabel}
            {today && (
              <>
                {" · "}H {formatTemp(today.maxC, w.units).replace(/[CF]$/, "")} L{" "}
                {formatTemp(today.minC, w.units).replace(/[CF]$/, "")}
              </>
            )}
          </div>
        </div>
      </div>
      {next.length > 0 && (
        <div className="hidden lg:flex gap-4 text-xs text-center opacity-90">
          {next.map((d) => (
            <div key={d.date} className="flex flex-col items-center gap-1">
              <span className="font-semibold">{short(d.date)}</span>
              <WeatherIcon icon={d.icon} size={18} />
              <span>{formatTemp(d.maxC, w.units).replace(/[CF]$/, "")}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
