import type { Metadata } from "next";
import { DateTime } from "luxon";
import { btn, Card, cx, EmptyState, input, label, PageHeader, Table, td, th } from "@/components/ui";
import { requireAdmin } from "@/server/auth/dal";
import { str } from "@/server/queries";
import { monthlyReport } from "@/server/services/reports";
import { todayIST } from "@/lib/domain/time";

export const metadata: Metadata = { title: "Reports" };

/** FR11: monthly hours, lates, absences and weekend count per agent, exportable for payroll. */
export default async function ReportsPage({ searchParams }: PageProps<"/admin/reports">) {
  await requireAdmin();
  const m = str((await searchParams).month);
  const month = /^\d{4}-\d{2}$/.test(m) ? m : todayIST().slice(0, 7);
  const rows = await monthlyReport(month);
  const nice = DateTime.fromFormat(month, "yyyy-MM").toFormat("LLLL yyyy");
  return (
    <>
      <PageHeader
        title="Monthly report"
        subtitle={`${nice} · published rosters and Zoom-derived attendance`}
        actions={<a className={btn.primary} href={`/api/reports/monthly?month=${month}`}>⬇ Export to Excel</a>}
      />
      <Card className="mb-4">
        <form method="get" className="flex items-end gap-2">
          <label className="block"><span className={label}>Month</span><input type="month" name="month" defaultValue={month} className={input} /></label>
          <button className={btn.secondary} type="submit">Show</button>
        </form>
      </Card>
      <Card>
        {rows.every((r) => r.shifts === 0) ? <EmptyState title={`No published shifts in ${nice}.`} /> : (
          <Table>
            <thead><tr>{["Agent", "Team", "Shifts", "Sched. h", "Worked h", "Present", "Lates", "Early", "Absent", "Leave days", "Weekends"].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.email}>
                  <td className={cx(td, "font-medium")}>{r.name}</td><td className={td}>{r.team}</td><td className={td}>{r.shifts}</td>
                  <td className={td}>{r.scheduledHours}</td><td className={td}>{r.workedHours}</td><td className={td}>{r.presentDays}</td>
                  <td className={cx(td, r.lates > 2 && "font-semibold text-amber-700")}>{r.lates}</td><td className={td}>{r.earlyLeaves}</td>
                  <td className={cx(td, r.absences > 0 && "font-semibold text-rose-700")}>{r.absences}</td><td className={td}>{r.leaveDays}</td><td className={td}>{r.weekendsWorked}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
