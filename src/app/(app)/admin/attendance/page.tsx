import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Badge, btn, Card, EmptyState, input, label, PageHeader, STATUS_META, StatusBadge, Table, td, th } from "@/components/ui";
import { requireAdmin } from "@/server/auth/dal";
import { prisma } from "@/server/db";
import { str } from "@/server/queries";
import { zoomMode } from "@/server/services/zoom";
import { correctAttendanceAction, releaseCorrectionAction, syncNowAction, uploadCsvAction } from "@/app/actions/admin";
import { addDays, formatDateLong, formatTime, IST, isoToDbDate, isValidISODate, todayIST } from "@/lib/domain/time";

export const metadata: Metadata = { title: "Attendance" };

/** FR9: Zoom-derived attendance per shift, sync, CSV fallback and corrections. */
export default async function AdminAttendancePage({ searchParams }: PageProps<"/admin/attendance">) {
  await requireAdmin();
  const sp = await searchParams;
  const date = isValidISODate(str(sp.date)) ? str(sp.date) : todayIST();
  const team = str(sp.team);
  const status = str(sp.status);
  const [teams, shifts] = await Promise.all([
    prisma.team.findMany({ orderBy: { displayName: "asc" } }),
    prisma.assignment.findMany({
      where: { date: isoToDbDate(date), week: { status: "PUBLISHED" }, user: team ? { team: { name: team as "VOUCHERS" | "TICKETING" } } : undefined },
      include: { attendance: true, template: true, user: { include: { team: true } } },
      orderBy: [{ startUtc: "asc" }, { user: { name: "asc" } }],
    }),
  ]);
  const rows = status ? shifts.filter((s) => (s.attendance?.status ?? "PENDING") === status) : shifts;
  const mode = zoomMode();
  const t = (d: Date | null | undefined) => (d ? formatTime(d, IST) : "");

  return (
    <>
      <PageHeader
        title="Attendance"
        subtitle={<>From Zoom Workplace activity · source: {mode === "api" ? "Zoom API" : mode === "mock" ? <Badge tone="amber">demo data (ZOOM_MOCK)</Badge> : <Badge tone="red">API not configured — use CSV upload</Badge>}</>}
        actions={<ActionForm action={syncNowAction} submitLabel="Sync now (yesterday + today)" submitClass={btn.secondary} inline />}
      />

      <div className="mb-6 grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card title="Filter">
          <form method="get" className="flex flex-wrap items-end gap-2">
            <div><label className={label} htmlFor="date">Date</label><input id="date" type="date" name="date" defaultValue={date} className={input} /></div>
            <div><label className={label} htmlFor="team">Team</label>
              <select id="team" name="team" defaultValue={team} className={input}><option value="">All</option>{teams.map((x) => <option key={x.id} value={x.name}>{x.displayName}</option>)}</select>
            </div>
            <div><label className={label} htmlFor="status">Status</label>
              <select id="status" name="status" defaultValue={status} className={input}><option value="">All</option>{Object.entries(STATUS_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
            </div>
            <button className={btn.secondary} type="submit">Show</button>
            <Link className={btn.secondary} href={`/admin/attendance?date=${addDays(date, -1)}`}>← Day</Link>
            <Link className={btn.secondary} href={`/admin/attendance?date=${addDays(date, 1)}`}>Day →</Link>
          </form>
        </Card>
        <Card title="Upload Zoom report (CSV fallback)">
          <ActionForm action={uploadCsvAction} submitLabel="Upload & recalculate">
            <input type="file" name="file" accept=".csv,text/csv" required className="block w-full text-sm" aria-label="Zoom CSV file" />
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="coversAll" className="mt-1" /> The file covers <strong>all</strong> agents for these days (mark agents missing from it as absent)</label>
          </ActionForm>
          <details className="mt-2 text-xs text-slate-500">
            <summary className="cursor-pointer">Accepted formats</summary>
            <p className="mt-1">Zoom “Sign In / Sign Out” activity export: <code>Email, Time, Type</code> (or <code>Email, Date, Time</code>), or a summary <code>Email, First Activity, Last Activity</code>. Times without a zone are read as IST. By default only agents listed in the file are updated; tick the box above if the export covers everyone, so agents without activity are marked absent. Corrected records are never overwritten.</p>
          </details>
        </Card>
      </div>

      <Card title={`${formatDateLong(date)} · ${rows.length} shift(s)`}>
        {rows.length === 0 ? <EmptyState title="No published shifts match." /> : (
          <Table>
            <thead><tr><th className={th}>Agent</th><th className={th}>Shift (IST)</th><th className={th}>First</th><th className={th}>Last</th><th className={th}>Status</th><th className={th}>Source</th><th className={th}>Correct</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((s) => (
                <tr key={s.id}>
                  <td className={td}><div className="font-medium">{s.user.name}</div><div className="text-xs text-slate-400">{s.user.team?.displayName}</div></td>
                  <td className={td}>{s.template.name}<div className="text-xs text-slate-400">{t(s.startUtc)}–{t(s.endUtc)}</div></td>
                  <td className={td}>{t(s.attendance?.firstActivity) || "—"}</td>
                  <td className={td}>{t(s.attendance?.lastActivity) || "—"}</td>
                  <td className={td}>
                    <StatusBadge status={s.attendance?.status} />
                    {!!s.attendance?.lateMinutes && <div className="text-xs text-amber-700">late {s.attendance.lateMinutes}m</div>}
                    {!!s.attendance?.earlyLeaveMinutes && <div className="text-xs text-amber-700">left {s.attendance.earlyLeaveMinutes}m early</div>}
                  </td>
                  <td className={td}>{s.attendance ? <Badge tone={s.attendance.manualOverride ? "violet" : "slate"} title={s.attendance.note ?? undefined}>{s.attendance.manualOverride ? "Corrected" : s.attendance.source}</Badge> : "—"}</td>
                  <td className={td}>
                    <details>
                      <summary className="cursor-pointer text-sm text-indigo-600">Edit</summary>
                      <div className="mt-2 w-64 space-y-2">
                        <ActionForm action={correctAttendanceAction} submitLabel="Save correction" submitClass={`${btn.primary} ${btn.small}`}>
                          <input type="hidden" name="assignmentId" value={s.id} />
                          <select name="status" defaultValue={s.attendance?.status ?? "PRESENT"} className={input} aria-label="Status">
                            {Object.entries(STATUS_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                          </select>
                          <div className="grid grid-cols-2 gap-2">
                            <input name="first" type="time" defaultValue={t(s.attendance?.firstActivity)} className={input} aria-label="First activity (IST)" />
                            <input name="last" type="time" defaultValue={t(s.attendance?.lastActivity)} className={input} aria-label="Last activity (IST)" />
                          </div>
                          <input name="reason" required placeholder="Reason (required)" className={input} aria-label="Reason" />
                        </ActionForm>
                        {s.attendance?.manualOverride && (
                          <ActionForm action={releaseCorrectionAction} submitLabel="Release to auto-sync" submitClass={`${btn.secondary} ${btn.small}`}>
                            <input type="hidden" name="assignmentId" value={s.id} />
                            <input name="reason" required placeholder="Reason" className={input} aria-label="Reason for release" />
                          </ActionForm>
                        )}
                      </div>
                    </details>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
