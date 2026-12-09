import Link from "next/link";
import { ShoppingCart, UtensilsCrossed } from "lucide-react";
import { requireUser, getCurrentDevice } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { can } from "@/lib/permissions";
import { eventChipStyle, eventPrimaryColor } from "@/lib/event-color";
import { getSettings } from "@/lib/settings";
import { AutoRefresher } from "@/components/AutoRefresher";
import { NotesWidget } from "@/components/NotesWidget";
import { HeroClock, HeroWeather } from "@/components/DashboardHero";
import { DashboardTodos, type DashTodo } from "@/components/DashboardTodos";
import { effectiveModuleIds } from "@/lib/modules";
import { expandOccurrences, ruleFromRow } from "@/lib/recurrence";
import { safeTimeZone, tzParts, zonedDayRange } from "@/lib/tz";

// v5.2.0 — dashboard rebuilt for the theme refresh:
//   hero (clock, date, family, weather) → Today timeline with a now-line →
//   to-dos you can tick, shopping / tonight's meal tiles, Coming up → notes.
// Everything reads theme tokens, so Bold and Pastel both come for free.

export default async function DashboardPage() {
  const me = await requireUser();
  const settings = await getSettings();
  const tz = safeTimeZone(settings.timezone);

  const device = await getCurrentDevice();
  let deviceHidden: unknown = null;
  if (device) {
    const row = await prisma.localDevice.findUnique({
      where: { id: device.id },
      select: { hiddenModules: true },
    });
    deviceHidden = row?.hiddenModules ?? null;
  }
  const visible = effectiveModuleIds({
    globalDisabled: settings.disabledModules,
    deviceHidden,
  });
  const showCalendar = visible.has("calendar") && can(me, "canViewCalendar");
  const showTodos = visible.has("todos") && can(me, "canViewTodos");
  const showShopping = visible.has("shopping") && can(me, "canViewShopping");
  const showMenu = visible.has("menu") && can(me, "canViewMenu");
  const showNotes = visible.has("notes");

  const now = new Date();
  const { start: todayStart, end: todayEnd } = zonedDayRange(now, tz);
  const in7 = new Date(todayStart.getTime() + 8 * 24 * 60 * 60 * 1000);

  // Menu entries are keyed by the local calendar day stored as 00:00 UTC.
  const tp = tzParts(now, tz);
  const menuDayKey = new Date(Date.UTC(tp.year, tp.month - 1, tp.day));

  const [eventRows, todoRows, openTodos, shoppingOpen, dinner, family] = await Promise.all([
    showCalendar
      ? prisma.event.findMany({
          where: {
            OR: [
              // One-offs that touch [today, +7d] — including multi-day ones
              // that started before today.
              { recurrenceFrequency: null, startAt: { lt: in7 }, endAt: { gt: todayStart } },
              { recurrenceFrequency: { not: null } },
            ],
          },
          take: 500,
          orderBy: { startAt: "asc" },
          include: {
            participants: {
              include: { user: { select: { name: true, color: true, avatarEmoji: true } } },
            },
          },
        })
      : [],
    showTodos
      ? prisma.todo.findMany({
          where: { done: false },
          orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { priority: "desc" }, { createdAt: "asc" }],
          take: 6,
          include: { assignee: { select: { name: true, color: true, avatarEmoji: true } } },
        })
      : [],
    showTodos ? prisma.todo.count({ where: { done: false } }) : 0,
    showShopping ? prisma.shoppingItem.count({ where: { done: false } }) : 0,
    showMenu
      ? prisma.menuEntry.findFirst({
          where: { date: menuDayKey, mealType: "DINNER" },
          orderBy: { position: "asc" },
          include: { recipe: { select: { title: true } } },
        })
      : null,
    prisma.user.findMany({
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true, color: true, avatarEmoji: true },
    }),
  ]);

  // Expand recurring rows and split into today / coming up.
  type Row = (typeof eventRows)[number];
  type Occ = { row: Row; start: Date; end: Date };
  const occs: Occ[] = [];
  for (const ev of eventRows) {
    const rule = ruleFromRow(ev);
    for (const o of expandOccurrences(
      { id: ev.id, startAt: ev.startAt, endAt: ev.endAt, recurrence: rule },
      todayStart,
      in7,
    )) {
      occs.push({ row: ev, start: o.occurrenceStart, end: o.occurrenceEnd });
    }
  }
  occs.sort((a, b) => a.start.getTime() - b.start.getTime());
  const today = occs
    .filter((o) => o.start < todayEnd && o.end > todayStart)
    .sort((a, b) => {
      if (a.row.allDay !== b.row.allDay) return a.row.allDay ? -1 : 1;
      return a.start.getTime() - b.start.getTime();
    });
  const comingUp = occs.filter((o) => o.start >= todayEnd).slice(0, 5);

  const fmtTime = (d: Date) =>
    d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", timeZone: tz });
  const fmtDay = (d: Date) => d.toLocaleDateString(undefined, { weekday: "short", timeZone: tz });

  // Index of the first timed event that hasn't started yet — the now-line
  // is drawn just above it.
  const nowIdx = today.findIndex((o) => !o.row.allDay && o.start > now);

  const todos: DashTodo[] = todoRows.map((t) => ({
    id: t.id,
    title: t.title,
    dueLabel: t.dueAt
      ? `Due ${t.dueAt.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", timeZone: tz })}`
      : null,
    pointsReward: t.pointsReward,
    assignee: t.assignee,
  }));

  const dinnerTitle = dinner ? dinner.recipe?.title || dinner.freeformTitle || null : null;

  const hour = tp.hour;
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const weatherOn = settings.weatherEnabled && settings.weatherShowOnHome;

  return (
    <div className="space-y-5">
      {/* v4.7.17 — keeps everything here fresh: on mount, tab focus, every 60 s. */}
      <AutoRefresher intervalMs={60_000} />

      {/* Kiosks act as a family member behind the scenes — a personal
          greeting there would greet the wrong person. */}
      {!device && (
        <h1 className="text-2xl font-bold">
          {greeting}, {me.name} 👋
        </h1>
      )}

      <section className="fh-hero p-5 sm:p-6 flex flex-wrap items-center gap-x-8 gap-y-4">
        <HeroClock timeZone={tz} />
        {family.length > 0 && (
          <div className="flex items-center" aria-label="Family">
            {family.map((u, i) => (
              <span
                key={u.id}
                title={u.name}
                className="fh-avatar w-11 h-11 text-xl"
                style={{ "--c": u.color, marginLeft: i ? -10 : 0 } as React.CSSProperties}
              >
                {u.avatarEmoji}
              </span>
            ))}
          </div>
        )}
        {weatherOn && (
          <div className="sm:ml-auto">
            <HeroWeather />
          </div>
        )}
      </section>

      <div
        className={`grid gap-5 ${
          showNotes ? "lg:grid-cols-[1.35fr_1fr_0.9fr] md:grid-cols-2" : "md:grid-cols-2"
        }`}
      >
        {showCalendar && (
          <section className="card p-5 flex flex-col">
            <div className="flex items-center gap-2 mb-4">
              <h2 className="font-bold text-lg">Today</h2>
              <span className="text-sm muted">
                {today.length} event{today.length === 1 ? "" : "s"}
              </span>
              <Link href="/calendar" className="ml-auto btn btn-secondary btn-sm">
                Calendar
              </Link>
            </div>
            {today.length === 0 ? (
              <p className="text-sm muted">Nothing on today. Enjoy it. ☀️</p>
            ) : (
              <ol className="space-y-2.5">
                {today.map((o, i) => (
                  <li key={`${o.row.id}:${o.start.toISOString()}`}>
                    {i === nowIdx && <NowLine label={fmtTime(now)} />}
                    <div className="flex items-stretch gap-3">
                      <div className="w-14 shrink-0 text-right text-xs font-bold muted pt-2 tabular-nums">
                        {o.row.allDay ? "All day" : fmtTime(o.start)}
                      </div>
                      <Link
                        href="/calendar"
                        className="ev-chip flex-1 min-w-0 rounded-xl px-3 py-2"
                        style={eventChipStyle(o.row) as React.CSSProperties}
                      >
                        <div className="font-bold text-sm truncate">
                          {o.row.starred ? "★ " : ""}
                          {o.row.title}
                        </div>
                        {(o.row.location || o.row.participants.length > 0) && (
                          <div className="text-xs opacity-85 truncate">
                            {o.row.participants.map((p) => p.user.avatarEmoji).join(" ")}
                            {o.row.location ? `${o.row.participants.length ? " · " : ""}${o.row.location}` : ""}
                          </div>
                        )}
                      </Link>
                    </div>
                  </li>
                ))}
                {nowIdx === -1 && today.some((o) => !o.row.allDay) && (
                  <li>
                    <NowLine label={fmtTime(now)} />
                  </li>
                )}
              </ol>
            )}
          </section>
        )}

        <div className="space-y-5 min-w-0">
          {showTodos && (
            <DashboardTodos todos={todos} openCount={openTodos} canEdit={can(me, "canEditTodos")} />
          )}

          {(showShopping || showMenu) && (
            <div className="grid grid-cols-2 gap-5">
              {showShopping && (
                <Tile
                  href="/shopping"
                  color="#ff7a1a"
                  icon={<ShoppingCart size={20} />}
                  value={String(shoppingOpen)}
                  label={shoppingOpen === 1 ? "item to buy" : "items to buy"}
                />
              )}
              {showMenu && (
                <Tile
                  href="/menu"
                  color="#06b386"
                  icon={<UtensilsCrossed size={20} />}
                  value={dinnerTitle ?? "—"}
                  label={dinnerTitle ? "tonight" : "no dinner planned"}
                  small
                />
              )}
            </div>
          )}

          {showCalendar && (
            <section className="card p-5">
              <h2 className="font-bold text-lg mb-3">Coming up</h2>
              {comingUp.length === 0 ? (
                <p className="text-sm muted">Nothing else in the next week.</p>
              ) : (
                <ul className="space-y-2.5">
                  {comingUp.map((o) => (
                    <li key={`${o.row.id}:${o.start.toISOString()}`} className="flex items-center gap-3 text-sm">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ background: eventPrimaryColor(o.row) }}
                      />
                      <span className="font-bold w-9 shrink-0">{fmtDay(o.start)}</span>
                      <span className="muted w-16 shrink-0 tabular-nums">
                        {o.row.allDay ? "All day" : fmtTime(o.start)}
                      </span>
                      <span className="truncate">{o.row.title}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>

        {showNotes && (
          <div className="md:col-span-2 lg:col-span-1 min-w-0">
            <NotesWidget layout="stack" />
          </div>
        )}
      </div>
    </div>
  );
}

function NowLine({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3 my-1" aria-label={`Now, ${label}`}>
      <span className="w-14 shrink-0 text-right text-[11px] font-extrabold text-brand-ink tabular-nums">
        {label}
      </span>
      <span className="relative flex-1 h-0.5 bg-brand rounded-full">
        <span className="absolute -left-1 -top-[3px] w-2 h-2 rounded-full bg-brand" />
      </span>
    </div>
  );
}

function Tile({
  href,
  color,
  icon,
  value,
  label,
  small = false,
}: {
  href: string;
  color: string;
  icon: React.ReactNode;
  value: string;
  label: string;
  small?: boolean;
}) {
  return (
    <Link href={href} className="card p-4 flex items-center gap-3 hover:brightness-[1.03] transition min-w-0">
      <span
        className="ev-chip ev-flat w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
        style={{ "--ev": color, "--ev-solid": color } as React.CSSProperties}
      >
        {icon}
      </span>
      <span className="min-w-0">
        <span className={`block font-head font-extrabold truncate ${small ? "text-base" : "text-2xl leading-none"}`}>
          {value}
        </span>
        <span className="block text-xs muted truncate">{label}</span>
      </span>
    </Link>
  );
}
