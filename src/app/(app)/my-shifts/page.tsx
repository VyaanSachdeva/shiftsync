import type { Metadata } from "next";
import Link from "next/link";
import { Badge, btn, Card, cx, EmptyState, PageHeader, shiftCode, shiftTone, Stat } from "@/components/ui";
import { requireUser } from "@/server/auth/dal";
import { prisma } from "@/server/db";
import { weekParam } from "@/server/queries";
import { loadWeekContext } from "@/server/services/core";
import { fmtHours, weeklyHours } from "@/lib/rules/engine";
import { addDays, dbDateToISO, formatDateLabel, isoToDbDate, isWeekendDate, todayIST, weekDates, zoneEquivalents } from "@/lib/domain/time";

export const metadata: Metadata = { title: "My shifts" };

export default async function MyShiftsPage({ searchParams }: PageProps<"/my-shifts">) {
  const user = await requireUser();
  const weekStart = weekParam((await searchParams).week);
  const today = todayIST();
  const week = await prisma.week.findUnique({ where: { weekStart: isoToDbDate(weekStart) } });
  const published = week?.status === "PUBLISHED";
  const [assignments, leaves, ctx] = await Promise.all([
    published ? prisma.assignment.findMany({ where: { weekId: week.id, userId: user.id }, include: { template: true }, orderBy: { date: "asc" } }) : Promise.resolve([]),
    prisma.leaveRequest.findMany({ where: { userId: user.id, status: "APPROVED", startDate: { lte: isoToDbDate(addDays(weekStart, 6)) }, endDate: { gte: isoToDbDate(weekStart) } } }),
    loadWeekContext(weekStart),
  ]);
  const hours = published ? weeklyHours(ctx, user.id) : null;
  const byDate = new Map(assignments.map((a) => [dbDateToISO(a.date), a]));
  const onLeave = (d: string) => leaves.some((l) => dbDateToISO(l.startDate) <= d && dbDateToISO(l.endDate) >= d);
  const timing = assignments[0]?.template;

  return (
    <>
      <PageHeader
        title="My shifts"
        subtitle={`Week of ${formatDateLabel(weekStart)}${user.teamDisplayName ? ` · ${user.teamDisplayName}` : ""}`}
        actions={
          <>
            <Link className={btn.secondary} href={`/my-shifts?week=${addDays(weekStart, -7)}`}>← Prev</Link>
            <Link className={btn.secondary} href="/my-shifts">This week</Link>
            <Link className={btn.secondary} href={`/my-shifts?week=${addDays(weekStart, 7)}`}>Next →</Link>
          </>
        }
      />
      {user.role === "ADMIN" && <p className="mb-4 text-sm text-slate-500">Admins are not scheduled. Use the dashboard to manage rosters.</p>}
      {!published ? (
        <EmptyState title="This week's roster hasn't been published yet.">You&apos;ll get a notification when it is.</EmptyState>
      ) : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Timing this week" value={timing ? timing.name : "—"} tone="indigo" />
            <Stat label="Shifts" value={assignments.length} />
            <Stat label="Hours" value={hours ? fmtHours(hours.totalMinutes) : "—"} tone={hours && !hours.meetsMinimum ? "red" : "green"} hint={hours ? `minimum ${fmtHours(hours.requiredMinutes)}${hours.leaveCreditMinutes ? ` · incl. ${fmtHours(hours.leaveCreditMinutes)} leave` : ""}` : undefined} />
            <Stat label="Weekend duty" value={assignments.some((a) => a.isWeekend) ? "Yes" : "No"} tone={assignments.some((a) => a.isWeekend) ? "amber" : "slate"} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {weekDates(weekStart).map((d) => {
              const a = byDate.get(d);
              const z = a ? zoneEquivalents(a.startUtc, a.endUtc) : null;
              return (
                <Card key={d} className={cx(d === today && "ring-2 ring-indigo-500", d < today && "opacity-70")}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold">{formatDateLabel(d)} {d === today && <Badge tone="indigo">Today</Badge>}</div>
                      {a ? (
                        <>
                          <div className="mt-1 text-lg font-semibold">{z!.ist}</div>
                          <div className="mt-1 space-y-0.5 text-xs text-slate-500">
                            <div>UK {z!.uk}</div>
                            <div>Spain {z!.spain}</div>
                          </div>
                        </>
                      ) : (
                        <div className="mt-1 text-sm text-slate-500">{onLeave(d) ? "On approved leave" : isWeekendDate(d) ? "Weekend off" : "No shift"}</div>
                      )}
                    </div>
                    {a ? (
                      <span className={cx("rounded-md border px-2 py-0.5 text-xs font-semibold", shiftTone(a.template.pattern, a.template.isNight))}>{shiftCode(a.template.pattern, a.template.isNight)}</span>
                    ) : onLeave(d) ? <Badge tone="blue">Leave</Badge> : null}
                  </div>
                  {a?.source === "SWAP" && <p className="mt-2 text-xs text-slate-500">↺ Changed by an approved swap</p>}
                  {a?.source === "MANUAL" && <p className="mt-2 text-xs text-slate-500">✎ Changed by an admin</p>}
                </Card>
              );
            })}
          </div>
          <p className="mt-4 text-xs text-slate-500">UK and Spanish times adjust automatically for daylight saving.</p>
        </>
      )}
    </>
  );
}
