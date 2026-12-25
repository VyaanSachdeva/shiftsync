import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Badge, btn, Card, cx, EmptyState, PageHeader, Stat, Table, td, th } from "@/components/ui";
import { requireAdmin } from "@/server/auth/dal";
import { prisma } from "@/server/db";
import { dashboardData } from "@/server/services/reports";
import { syncNowAction } from "@/app/actions/admin";
import { formatDateLong, formatDateTime } from "@/lib/domain/time";
import { zoomMode } from "@/server/services/zoom";

export const metadata: Metadata = { title: "Dashboard" };

/** FR10: today's attendance by team, coverage per shift, weekly hours, weekend fairness. */
export default async function AdminDashboard() {
  await requireAdmin();
  const d = await dashboardData();
  const [pendingSwaps, pendingLeave] = await Promise.all([
    prisma.swapRequest.count({ where: { status: "PENDING_ADMIN" } }),
    prisma.leaveRequest.count({ where: { status: "PENDING" } }),
  ]);
  const below = d.hours.filter((h) => h.below);
  const mode = zoomMode();
  const totals = d.teams.reduce((a, t) => ({ scheduled: a.scheduled + t.scheduled, here: a.here + t.present + t.late + t.earlyLeave, absent: a.absent + t.absent, late: a.late + t.late }), { scheduled: 0, here: 0, absent: 0, late: 0 });

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle={<>{formatDateLong(d.date)} · Zoom sync: {mode === "api" ? "Zoom API" : mode === "mock" ? <Badge tone="amber">demo data</Badge> : <Badge tone="red">not configured</Badge>}{d.lastSync && <> · last run {formatDateTime(d.lastSync.timestamp)}</>}</>}
        actions={<ActionForm action={syncNowAction} submitLabel="Sync attendance now" submitClass={btn.secondary} inline />}
      />

      {(pendingSwaps > 0 || pendingLeave > 0 || !d.weekPublished) && (
        <div className="mb-6 flex flex-wrap gap-2">
          {!d.weekPublished && <Link href="/admin/roster" className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 ring-1 ring-rose-200">This week&apos;s roster is not published →</Link>}
          {pendingSwaps > 0 && <Link href="/admin/swaps" className="rounded-lg bg-indigo-50 px-3 py-2 text-sm font-medium text-indigo-700 ring-1 ring-indigo-200">{pendingSwaps} swap(s) to approve →</Link>}
          {pendingLeave > 0 && <Link href="/admin/leave" className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800 ring-1 ring-amber-200">{pendingLeave} leave request(s) →</Link>}
        </div>
      )}

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Scheduled today" value={totals.scheduled} />
        <Stat label="Present" value={totals.here} tone="green" hint="incl. late / early leave" />
        <Stat label="Late" value={totals.late} tone="amber" />
        <Stat label="Absent" value={totals.absent} tone="red" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Today's attendance by team" actions={<Link href="/admin/attendance" className="text-sm text-indigo-600 hover:underline">Details</Link>}>
          {d.teams.every((t) => t.scheduled === 0) ? <EmptyState title="No published shifts today." /> : (
            <Table>
              <thead><tr><th className={th}>Team</th><th className={th}>Sched.</th><th className={th}>Present</th><th className={th}>Late</th><th className={th}>Early</th><th className={th}>Absent</th><th className={th}>Pending</th><th className={th}>Leave</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {d.teams.map((t) => (
                  <tr key={t.id}>
                    <td className={cx(td, "font-medium")}>{t.name}</td><td className={td}>{t.scheduled}</td>
                    <td className={cx(td, "text-emerald-700")}>{t.present}</td><td className={cx(td, "text-amber-700")}>{t.late}</td>
                    <td className={cx(td, "text-amber-700")}>{t.earlyLeave}</td><td className={cx(td, "text-rose-700")}>{t.absent}</td>
                    <td className={td}>{t.pending}</td><td className={td}>{t.onLeave}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>

        <Card title="Coverage per shift today">
          {d.coverage.length === 0 ? <EmptyState title="No shifts today." /> : (
            <ul className="space-y-3">
              {d.coverage.map((c) => {
                const pct = c.scheduled ? Math.round((c.present / c.scheduled) * 100) : 0;
                return (
                  <li key={c.id}>
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium">{c.name} <span className="font-normal text-slate-500">· {c.time}</span></span>
                      <span className={cx(c.scheduled < c.min && "text-rose-600 font-semibold")}>{c.present}/{c.scheduled} in · min {c.min}</span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-indigo-500" style={{ width: `${pct}%` }} /></div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card title={`Weekly hours (week of ${d.weekStart})`} actions={below.length ? <Badge tone="red">{below.length} below minimum</Badge> : <Badge tone="green">all ≥ minimum</Badge>}>
          <div className="max-h-96 overflow-y-auto">
            <Table>
              <thead className="sticky top-0 bg-white"><tr><th className={th}>Agent</th><th className={th}>Team</th><th className={th}>Scheduled</th><th className={th}>Required</th><th className={th}>Worked so far</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {d.hours.map((h) => (
                  <tr key={h.id} className={cx(h.below && "bg-rose-50")}>
                    <td className={cx(td, "font-medium")}>{h.name}</td><td className={td}>{h.team}</td>
                    <td className={cx(td, h.below && "font-semibold text-rose-700")}>{h.totalHours}h{h.leaveCreditHours ? <span className="text-xs text-slate-400"> (incl. {h.leaveCreditHours}h leave)</span> : null}</td>
                    <td className={td}>{h.requiredHours}h</td><td className={td}>{h.workedHours}h</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        </Card>

        <Card title="Weekend rotation fairness" actions={<span className="text-xs text-slate-500">weekends worked (published)</span>}>
          {d.rotation.length === 0 ? <EmptyState title="No weekend history yet." /> : (
            <div className="space-y-5">
              {[...new Set(d.rotation.map((r) => r.team.displayName))].map((team) => {
                const rows = d.rotation.filter((r) => r.team.displayName === team);
                const max = Math.max(1, ...rows.map((r) => r.weekendsWorkedCount));
                const min = Math.min(...rows.map((r) => r.weekendsWorkedCount));
                return (
                  <div key={team}>
                    <div className="mb-2 flex items-center justify-between text-sm"><span className="font-medium">{team}</span><span className="text-xs text-slate-500">spread {min}–{max}</span></div>
                    <ul className="space-y-1">
                      {rows.map((r) => (
                        <li key={r.id} className="grid grid-cols-[9rem_1fr_2rem] items-center gap-2 text-xs">
                          <span className="truncate">{r.user.name}</span>
                          <div className="h-2 rounded-full bg-slate-100"><div className="h-full rounded-full bg-amber-400" style={{ width: `${(r.weekendsWorkedCount / max) * 100}%` }} /></div>
                          <span className="text-right tabular-nums">{r.weekendsWorkedCount}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
