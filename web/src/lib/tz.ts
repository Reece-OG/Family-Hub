// v5.2.0 — small IANA-timezone helpers (no dependencies). Shared by the
// weekly-reboot scheduler and the dashboard's "today" window, which both need
// wall-clock days in the family's timezone rather than the server's (UTC in
// Docker).

export function tzParts(date: Date, timeZone: string) {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const p: Record<string, string> = {};
  for (const part of dtf.formatToParts(date)) p[part.type] = part.value;
  return {
    year: Number(p.year),
    month: Number(p.month), // 1-12
    day: Number(p.day),
    hour: Number(p.hour) % 24,
    minute: Number(p.minute),
    second: Number(p.second),
  };
}

function tzOffsetMs(date: Date, timeZone: string): number {
  const p = tzParts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** The instant at which the given wall-clock time occurs in `timeZone`. */
export function wallTimeToUtc(
  y: number,
  m0: number,
  d: number,
  h: number,
  mi: number,
  timeZone: string,
): Date {
  const guess = Date.UTC(y, m0, d, h, mi);
  const off1 = tzOffsetMs(new Date(guess), timeZone);
  let t = guess - off1;
  // Second pass settles the DST-transition case where the first guess
  // landed on the other side of the change.
  const off2 = tzOffsetMs(new Date(t), timeZone);
  if (off2 !== off1) t = guess - off2;
  return new Date(t);
}

/** Validates an IANA zone name, falling back to UTC. */
export function safeTimeZone(tz: string | null | undefined): string {
  if (!tz) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

/** [start, end) of the calendar day containing `date`, in `timeZone`. */
export function zonedDayRange(date: Date, timeZone: string): { start: Date; end: Date } {
  const p = tzParts(date, timeZone);
  const start = wallTimeToUtc(p.year, p.month - 1, p.day, 0, 0, timeZone);
  const next = new Date(Date.UTC(p.year, p.month - 1, p.day + 1));
  const end = wallTimeToUtc(
    next.getUTCFullYear(),
    next.getUTCMonth(),
    next.getUTCDate(),
    0,
    0,
    timeZone,
  );
  return { start, end };
}
