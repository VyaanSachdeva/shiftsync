import type { Metadata } from "next";
import Link from "next/link";
import { Card, EmptyState, PageHeader, Stat, StatusBadge, Table, td, th } from "@/components/ui";
import { requireUser } from "@/server/auth/dal";
import { prisma } from "@/server/db";
import { dbDateToISO, formatDateLabel, formatTime, IST, isoToDbDate, monthRange, todayIST } from "@/lib/domain/time";
import { str } from "@/server/queries";
import { DateTime } from "luxon";

export const metadata: Metadata = { title: "My attendance" };

/** Own attendance and hours, derived from Zoom Workplace activity. */
export default async function MyAttendancePage({ searchParams }: PageProps<"/attendance">) {
  const user = await requireUser();
  const m = str((await searchParams).month);
  const month = /^\d{4}-\d{2}$/.test(m) ? m : todayIST().slice(0, 7);
  const range = monthRange(month);
  const shifts = await prisma.assignment.findMany({
    where: { userId: user.id, date: { gte: isoToDbDate(range.start), lte: isoToDbDate(range.end) }, week: { status: "PUBLISHED" } },
    include: { template: true, attendance: true },
    orderBy: { date: "desc" },
  });
  const past = shifts.filter((s) => s.startUtc <= new Date());
  const worked = past.reduce((a, s) => a + (s.attendance?.workedMinutes ?? 0), 0) / 60;
  const count = (st: string) => past.filter((s) => s.attendance?.status === st).length;
  const prev = DateTime.fromFormat(month, "yyyy-MM").minus({ months: 1 }).toFormat("yyyy-MM");
  const next = DateTime.fromFormat(month, "yyyy-MM").plus({ months: 1 }).toFormat("yyyy-MM");

  return (
    <>
      <PageHeader
        title="My attendance"
        subtitle={<>Based on your Zoom Workplace sign-in activity · {DateTime.fromFormat(month, "yyyy-MM").toFormat("LLLL yyyy")} · <Link className="text-indigo-600 hover:underline" href={`/attendance?month=${prev}`}>← prev</Link> · <Link className="text-indigo-600 hover:underline" href={`/attendance?month=${next}`}>next →</Link></>}
      />
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Stat label="Worked hours" value={worked.toFixed(1)} tone="indigo" />
        <Stat label="Present" value={count("PRESENT")} tone="green" />
        <Stat label="Late" value={count("LATE")} tone="amber" />
        <Stat label="Early leave" value={count("EARLY_LEAVE")} tone="amber" />
        <Stat label="Absent" value={count("ABSENT")} tone="red" />
      </div>
      <Card title="Shifts">
        {past.length === 0 ? <EmptyState title="No attendance yet this month." /> : (
          <Table>
            <thead><tr><th className={th}>Date</th><th className={th}>Shift (IST)</th><th className={th}>First activity</th><th className={th}>Last activity</th><th className={th}>Status</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {past.map((s) => (
                <tr key={s.id}>
                  <td className={td}>{formatDateLabel(dbDateToISO(s.date))}</td>
                  <td className={td}>{s.template.name} · {formatTime(s.startUtc, IST)}–{formatTime(s.endUtc, IST)}</td>
                  <td className={td}>{s.attendance?.firstActivity ? formatTime(s.attendance.firstActivity, IST) : "—"}</td>
                  <td className={td}>{s.attendance?.lastActivity ? formatTime(s.attendance.lastActivity, IST) : "—"}</td>
                  <td className={td}>
                    <StatusBadge status={s.attendance?.status} />
                    {s.attendance?.lateMinutes ? <span className="ml-1 text-xs text-slate-500">+{s.attendance.lateMinutes}m</span> : null}
                    {s.attendance?.manualOverride && <span className="ml-1 text-xs text-slate-500" title={s.attendance.note ?? ""}>(corrected)</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <p className="mt-3 text-xs text-slate-500">Think something is wrong? Ask an admin — they can correct a record with a reason.</p>
      </Card>
    </>
  );
}
