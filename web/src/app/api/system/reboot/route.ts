import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireParent } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { getSettings } from "@/lib/settings";
import { isUpdaterAvailable } from "@/lib/system-updates";
import {
  REBOOT_TIME_OPTIONS,
  getRebootStatus,
  isValidRebootTime,
  nextRebootAt,
  scheduleFileExists,
  writeRebootSchedule,
} from "@/lib/system-reboot";

export const dynamic = "force-dynamic";

// v5.1.0 — weekly maintenance reboot schedule.
//
// GET  → current schedule, host status, computed next run.
// PUT  → { day, time } — moves the reboot. There is deliberately no way to
//        disable it.

async function buildResponse() {
  const settings = await getSettings();
  const schedule = {
    day: settings.rebootDay,
    time: settings.rebootTime,
    timezone: settings.timezone,
  };
  const available = await isUpdaterAvailable();

  // Self-heal: if the host can see us but has never been handed a schedule
  // (fresh install, or first boot after the v5.1.0 host step), give it one
  // so the reboot lands at the parent's chosen slot rather than the host's
  // built-in Sunday 03:00 fallback.
  if (available && !(await scheduleFileExists())) {
    await writeRebootSchedule(schedule).catch(() => false);
  }

  const status = available ? await getRebootStatus() : null;
  // "Applied" means the host has rewritten its timer for exactly this slot.
  const applied = Boolean(
    status &&
      status.day === schedule.day &&
      status.time === schedule.time &&
      (status.timezone === null || status.timezone === schedule.timezone),
  );
  const next = nextRebootAt(schedule);

  return {
    schedule,
    timeOptions: REBOOT_TIME_OPTIONS,
    available,
    // available=true but no status file → the one-time host step for v5.1.0
    // hasn't been run on this CT yet.
    hostReady: Boolean(status),
    applied,
    status,
    nextRebootAt: next ? next.toISOString() : null,
  };
}

export async function GET() {
  try {
    await requireParent();
    return NextResponse.json(await buildResponse());
  } catch (e) {
    return handleError(e);
  }
}

const putSchema = z.object({
  day: z.number().int().min(0).max(6),
  time: z.string().refine(isValidRebootTime, {
    message: "Reboot time must be between 02:00 and 04:00 in 15-minute steps",
  }),
});

export async function PUT(req: NextRequest) {
  try {
    await requireParent();
    const input = putSchema.parse(await req.json());
    await getSettings(); // ensure the singleton row exists before update()
    const settings = await prisma.appSettings.update({
      where: { id: "singleton" },
      data: { rebootDay: input.day, rebootTime: input.time },
    });
    await writeRebootSchedule({
      day: settings.rebootDay,
      time: settings.rebootTime,
      timezone: settings.timezone,
    });
    return NextResponse.json(await buildResponse());
  } catch (e) {
    if (e instanceof z.ZodError) {
      return NextResponse.json(
        { error: e.errors[0]?.message ?? "Invalid input", details: e.errors },
        { status: 400 },
      );
    }
    return handleError(e);
  }
}
