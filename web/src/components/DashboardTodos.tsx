"use client";

// v5.2.0 — dashboard to-do card. Tick straight from the home screen (kiosk
// friendly); the row strikes through immediately and the server data is
// refreshed behind it so counts and points stay right.

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";

export type DashTodo = {
  id: string;
  title: string;
  dueLabel: string | null;
  pointsReward: number;
  assignee: { name: string; color: string; avatarEmoji: string } | null;
};

export function DashboardTodos({
  todos,
  openCount,
  canEdit,
}: {
  todos: DashTodo[];
  openCount: number;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [done, setDone] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);

  async function tick(id: string) {
    if (!canEdit || busy) return;
    const next = !done.has(id);
    setBusy(id);
    setDone((prev) => {
      const s = new Set(prev);
      if (next) s.add(id);
      else s.delete(id);
      return s;
    });
    try {
      const r = await fetch(`/api/todos/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ done: next }),
      });
      if (!r.ok) throw new Error();
      // Let the strike-through register before the row leaves the list.
      setTimeout(() => router.refresh(), 900);
    } catch {
      setDone((prev) => {
        const s = new Set(prev);
        if (next) s.delete(id);
        else s.add(id);
        return s;
      });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card p-5">
      <div className="flex items-center mb-1">
        <h2 className="font-bold text-lg">To-dos</h2>
        <Link href="/todos" className="ml-auto text-sm muted hover:underline">
          {openCount} open →
        </Link>
      </div>
      {todos.length === 0 ? (
        <p className="text-sm muted py-2">All done — nice work. 🎉</p>
      ) : (
        <ul>
          {todos.map((t) => {
            const isDone = done.has(t.id);
            return (
              <li
                key={t.id}
                className="flex items-center gap-3 py-2.5 border-b last:border-b-0 border-[rgb(var(--border))]"
              >
                <button
                  type="button"
                  onClick={() => tick(t.id)}
                  disabled={!canEdit}
                  aria-label={isDone ? `Mark "${t.title}" not done` : `Mark "${t.title}" done`}
                  className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center shrink-0 transition-colors ${
                    isDone ? "bg-brand border-brand text-on-brand" : "border-[rgb(var(--border))]"
                  }`}
                >
                  {isDone && <Check size={14} strokeWidth={3} />}
                </button>
                {t.assignee && (
                  <span
                    className="fh-avatar w-7 h-7 text-sm"
                    style={{ "--c": t.assignee.color } as React.CSSProperties}
                    title={t.assignee.name}
                  >
                    {t.assignee.avatarEmoji}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className={`text-sm font-medium truncate ${isDone ? "line-through muted" : ""}`}>
                    {t.title}
                  </div>
                  {t.dueLabel && <div className="text-xs muted">{t.dueLabel}</div>}
                </div>
                {t.pointsReward > 0 && (
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[rgb(var(--surface-2))] muted shrink-0">
                    +{t.pointsReward}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
