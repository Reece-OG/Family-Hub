/**
 * v5.1.0 — mandatory weekly maintenance reboot of the LXC.
 *
 * Same privilege split as system-updates.ts: the app never runs systemctl.
 * It writes the chosen slot to
 *
 *   /var/lib/family-hub/state/reboot-schedule.json   (app → host)
 *
 * and the host's family-hub-reboot-schedule.path unit fires
 * `state-helper.sh reboot-apply`, which rewrites family-hub-reboot.timer and
 * reports back via
 *
 *   /var/lib/family-hub/state/reboot-status.json     (host → app)
 *
 * The reboot can't be turned off — only moved. If the host has never seen a
 * schedule file it falls back to Sunday 03:00, so a fresh install is covered
 * before anyone opens Settings.
 */
import { promises as fs } from "fs";
import path from "path";
import { isUpdaterAvailable } from "./system-updates";
import { safeTimeZone, tzParts, wallTimeToUtc } from "./tz";

const STATE_DIR = process.env.FAMILY_HUB_STATE_DIR || "/var/lib/family-hub/state";
const SCHEDULE_FILE = path.join(STATE_DIR, "reboot-schedule.json");
const STATUS_FILE = path.join(STATE_DIR, "reboot-status.json");

export const REBOOT_DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

// 02:00 → 04:00 inclusive, 15-minute steps. Kept narrow on purpose: it's the
// quietest window for a family dashboard, and well clear of the daily
// update check (which runs around midnight with up to an hour of jitter).
export const REBOOT_TIME_OPTIONS: string[] = (() => {
  const out: string[] = [];
  for (let mins = 120; mins <= 240; mins += 15) {
    out.push(
      `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`,
    );
  }
  return out;
})();

export type RebootSchedule = { day: number; time: string; timezone: string };

export type RebootStatus = {
  day: number;
  time: string;
  timezone: string | null;
  onCalendar: string;
  appliedAt: string;
  lastBoot: string | null;
  lastScheduledReboot: string | null;
  lastSkippedAt: string | null;
  lastSkipReason: string | null;
  error: string | null;
};

export function isValidRebootTime(t: string): boolean {
  return REBOOT_TIME_OPTIONS.includes(t);
}

export async function getRebootStatus(): Promise<RebootStatus | null> {
  try {
    const raw = await fs.readFile(STATUS_FILE, "utf8");
    return JSON.parse(raw) as RebootStatus;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code !== "ENOENT") {
      // eslint-disable-next-line no-console
      console.warn("[system-reboot] failed to read status:", err);
    }
    return null;
  }
}

export async function scheduleFileExists(): Promise<boolean> {
  try {
    await fs.stat(SCHEDULE_FILE);
    return true;
  } catch {
    return false;
  }
}

/**
 * Write the schedule for the host to pick up. Returns false (without
 * throwing) when the state dir isn't mounted — bare docker-compose and
 * `npm run dev` installs simply don't get the host-side reboot.
 *
 * Written in one go (open/write/close) rather than tmp+rename so systemd's
 * PathChanged watcher sees a close-after-write on the watched path itself.
 * The payload is a single short line, and the host validates every field
 * and keeps the previous schedule if anything looks wrong.
 */
export async function writeRebootSchedule(s: RebootSchedule): Promise<boolean> {
  if (!(await isUpdaterAvailable())) return false;
  const payload = JSON.stringify({
    day: s.day,
    time: s.time,
    timezone: s.timezone,
    updatedAt: new Date().toISOString(),
  });
  await fs.writeFile(SCHEDULE_FILE, payload + "\n", { mode: 0o664 });
  return true;
}

// ---------------------------------------------------------------------------
// Next-run calculation. Done app-side (rather than parsing systemd's
// NextElapseUSecRealtime, whose format varies by version and locale) so the
// UI can show "Next reboot: Sun 13 Dec, 3:00 AM" even before the host has
// applied a just-saved change.
// ---------------------------------------------------------------------------

export function nextRebootAt(
  schedule: RebootSchedule,
  now: Date = new Date(),
): Date | null {
  const [hh, mm] = schedule.time.split(":").map(Number);
  const tz = safeTimeZone(schedule.timezone);
  for (let i = 0; i <= 7; i++) {
    const p = tzParts(new Date(now.getTime() + i * 86_400_000), tz);
    const weekday = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
    if (weekday !== schedule.day) continue;
    const candidate = wallTimeToUtc(p.year, p.month - 1, p.day, hh, mm, tz);
    if (candidate.getTime() > now.getTime()) return candidate;
  }
  return null;
}
