/**
 * Weekly roster grid (FR2). Server component.
 *  - Everyone sees the full roster of both teams.
 *  - Admin-only details: leave type/reason and attendance flags.
 *  - Filters: team, day, shift template (via query string, works without JS).
 */
import Link from "next/link";
import { addDays, formatDateLabel, isWeekendDate, todayIST, weekDates, zoneEquivalents } from "@/lib/domain/time";
import type { WeekRoster } from "@/server/queries";
import { Badge, btn, cx, EmptyState, input, shiftCode, shiftTone, STATUS_META, StatusBadge } from "./ui";

export interface RosterFilters {
  team: string;
  day: string;
  shift: string;
}

const dot: Record<string, string> = {
  PRESENT: "bg-emerald-500", LATE: "bg-amber-500", EARLY_LEAVE: "bg-orange-500", ABSENT: "bg-rose-600", ON_LEAVE: "bg-sky-500", PENDING: "bg-slate-300",
};

export function RosterFiltersForm({ path, weekStart, filters, roster, weekInPath = false }: { path: string; weekStart: string; filters: RosterFilters; roster: WeekRoster; weekInPath?: boolean }) {
  const days = weekDates(weekStart);
  const extra = `${filters.team ? `&team=${filters.team}` : ""}${filters.shift ? `&shift=${filters.shift}` : ""}`;
  // Admin review pages carry the week in the path (/admin/roster/2027-01-04).
  const q = (ws: string) => (weekInPath ? `${path.replace(/[^/]+$/, ws)}?${extra.slice(1)}` : `${path}?week=${ws}${extra}`);
  return (
    <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
      <div className="flex items-center gap-2">
        <Link className={btn.secondary} href={q(addDays(weekStart, -7))} aria-label="Previous week">←</Link>
        <div className="min-w-[11rem] text-center text-sm font-medium text-slate-700">
          {formatDateLabel(weekStart)} – {formatDateLabel(addDays(weekStart, 6))}
        </div>
        <Link className={btn.secondary} href={q(addDays(weekStart, 7))} aria-label="Next week">→</Link>
      </div>
      <form method="get" action={path} className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end">
        {!weekInPath && <input type="hidden" name="week" value={weekStart} />}
        <select name="team" defaultValue={filters.team} className={`${input} sm:!w-40`} aria-label="Team">
          <option value="">All teams</option>
          {roster.teams.map((t) => <option key={t.id} value={t.name}>{t.displayName}</option>)}
        </select>
        <select name="day" defaultValue={filters.day} className={`${input} sm:!w-40`} aria-label="Day">
          <option value="">Whole week</option>
          {days.map((d) => <option key={d} value={d}>{formatDateLabel(d)}</option>)}
        </select>
        <select name="shift" defaultValue={filters.shift} className={`${input} sm:!w-44`} aria-label="Shift">
          <option value="">All shifts</option>
          {roster.templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <button className={btn.secondary} type="submit">Filter</button>
      </form>
    </div>
  );
}

export function RosterGrid({
  roster, weekStart, filters, isAdmin, currentUserId,
}: {
  roster: WeekRoster; weekStart: string; filters: RosterFilters; isAdmin: boolean; currentUserId: string;
}) {
  if (!roster.week) {
    return <EmptyState title="No published roster for this week yet.">{isAdmin ? "Generate it from Rosters." : "You'll be notified when it is published."}</EmptyState>;
  }
  const today = todayIST();
  const days = filters.day ? [filters.day] : weekDates(weekStart);
  const teams = roster.teams.filter((t) => !filters.team || t.name === filters.team);
  const byKey = new Map(roster.assignments.map((a) => [`${a.userId}|${a.dateISO}`, a]));
  const leaveOn = (userId: string, date: string) => roster.leaves.find((l) => l.userId === userId && l.startISO <= date && l.endISO >= date);

  // Day view: list grouped by shift — easier to read on a phone.
  if (filters.day) {
    const date = filters.day;
    return (
      <div className="space-y-4">
        {roster.templates
          .filter((t) => !filters.shift || t.id === filters.shift)
          .map((t) => {
            const people = roster.assignments.filter((a) => a.dateISO === date && a.templateId === t.id && teams.some((tm) => tm.id === roster.agents.find((u) => u.id === a.userId)?.teamId));
            if (people.length === 0) return null;
            const z = zoneEquivalents(people[0].startUtc, people[0].endUtc);
            return (
              <section key={t.id} className="rounded-xl border border-slate-200 bg-white shadow-sm">
                <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className={cx("rounded-md border px-2 py-0.5 text-xs font-semibold", shiftTone(t.pattern, t.isNight))}>{shiftCode(t.pattern, t.isNight)}</span>
                    <span className="font-medium">{t.name}</span>
                    <Badge>{people.length} agents</Badge>
                  </div>
                  <div className="text-xs text-slate-500">{z.ist} · UK {z.uk} · Spain {z.spain}</div>
                </header>
                <ul className="divide-y divide-slate-100">
                  {people
                    .map((a) => ({ a, u: roster.agents.find((x) => x.id === a.userId)! }))
                    .sort((x, y) => x.u.name.localeCompare(y.u.name))
                    .map(({ a, u }) => (
                      <li key={a.id} className={cx("flex items-center justify-between px-4 py-2 text-sm", u.id === currentUserId && "bg-indigo-50")}>
                        <span>{u.name} <span className="text-xs text-slate-400">· {u.team?.displayName}</span></span>
                        {isAdmin && <StatusBadge status={a.attendance?.status} />}
                      </li>
                    ))}
                </ul>
              </section>
            );
          })}
        <OnLeaveList roster={roster} date={date} isAdmin={isAdmin} teams={teams.map((t) => t.id)} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {teams.map((team) => {
        const members = roster.agents.filter((a) => a.teamId === team.id);
        const visible = members.filter((m) => !filters.shift || roster.assignments.some((a) => a.userId === m.id && a.templateId === filters.shift));
        return (
          <section key={team.id} className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <header className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <h2 className="font-semibold">{team.displayName} <span className="text-sm font-normal text-slate-500">· {visible.length} agents</span></h2>
            </header>
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <th className="sticky left-0 z-10 bg-slate-50 px-3 py-2 text-left font-semibold">Agent</th>
                    {days.map((d) => (
                      <th key={d} className={cx("px-2 py-2 text-center font-semibold whitespace-nowrap", isWeekendDate(d) && "bg-slate-100", d === today && "text-indigo-700")}>
                        {formatDateLabel(d)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visible.map((m) => (
                    <tr key={m.id} className={cx(m.id === currentUserId && "bg-indigo-50/60")}>
                      <th scope="row" className={cx("sticky left-0 z-10 whitespace-nowrap px-3 py-2 text-left font-medium", m.id === currentUserId ? "bg-indigo-50" : "bg-white")}>
                        {m.name}
                      </th>
                      {days.map((d) => {
                        const a = byKey.get(`${m.id}|${d}`);
                        const leave = leaveOn(m.id, d);
                        const show = a && (!filters.shift || a.templateId === filters.shift);
                        return (
                          <td key={d} className={cx("px-2 py-1.5 text-center", isWeekendDate(d) && "bg-slate-50")}>
                            {show ? (
                              <span
                                className={cx("relative inline-flex min-w-[2.75rem] justify-center rounded-md border px-1.5 py-0.5 text-xs font-semibold", shiftTone(a.template.pattern, a.template.isNight))}
                                title={`${a.template.name} ${a.template.startTimeIST}–${a.template.endTimeIST} IST${a.source !== "AUTO" ? ` (${a.source.toLowerCase()})` : ""}${isAdmin && a.attendance ? ` · ${STATUS_META[a.attendance.status].label}` : ""}`}
                              >
                                {shiftCode(a.template.pattern, a.template.isNight)}
                                {a.source === "SWAP" && <span className="ml-0.5" aria-label="swapped">↺</span>}
                                {isAdmin && a.attendance && a.attendance.status !== "PENDING" && (
                                  <span className={cx("absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full ring-2 ring-white", dot[a.attendance.status])} aria-label={STATUS_META[a.attendance.status].label} />
                                )}
                              </span>
                            ) : leave ? (
                              <span className="inline-flex rounded-md border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-xs font-medium text-sky-700" title={isAdmin ? `${leave.type}: ${leave.reason}` : "On leave"}>
                                Leave
                              </span>
                            ) : (
                              <span className="text-xs text-slate-300">—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
      <Legend isAdmin={isAdmin} templates={roster.templates} />
    </div>
  );
}

function OnLeaveList({ roster, date, isAdmin, teams }: { roster: WeekRoster; date: string; isAdmin: boolean; teams: string[] }) {
  const list = roster.leaves.filter((l) => l.startISO <= date && l.endISO >= date && teams.includes(roster.agents.find((a) => a.id === l.userId)?.teamId ?? ""));
  if (list.length === 0) return null;
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <h3 className="mb-2 text-sm font-semibold">On leave</h3>
      <ul className="space-y-1 text-sm">
        {list.map((l) => (
          <li key={l.id}>{roster.agents.find((a) => a.id === l.userId)?.name}{isAdmin && <span className="text-slate-500"> — {l.type.toLowerCase()}: {l.reason}</span>}</li>
        ))}
      </ul>
    </section>
  );
}

function Legend({ isAdmin, templates }: { isAdmin: boolean; templates: WeekRoster["templates"] }) {
  return (
    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
      {templates.filter((t) => t.active).map((t) => (
        <span key={t.id} className="inline-flex items-center gap-1">
          <span className={cx("rounded border px-1 font-semibold", shiftTone(t.pattern, t.isNight))}>{shiftCode(t.pattern, t.isNight)}</span>
          {t.name} {t.startTimeIST}–{t.endTimeIST} IST
        </span>
      ))}
      <span>↺ swapped</span>
      {isAdmin && (
        <span className="inline-flex items-center gap-2">
          {(["PRESENT", "LATE", "EARLY_LEAVE", "ABSENT"] as const).map((s) => (
            <span key={s} className="inline-flex items-center gap-1"><span className={cx("h-2 w-2 rounded-full", dot[s])} />{STATUS_META[s].label}</span>
          ))}
        </span>
      )}
    </div>
  );
}
