import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { Badge, btn, Card, EmptyState, input, label, PageHeader, Table, td, th } from "@/components/ui";
import { LEAVE_TYPES, REQUEST_STATUS } from "@/components/labels";
import { requireAdmin } from "@/server/auth/dal";
import { prisma } from "@/server/db";
import { leaveImpact } from "@/server/services/leave";
import { decideLeaveAction, recordLeaveAction } from "@/app/actions/admin";
import { datesBetween, dbDateToISO, formatDateLabel, todayIST } from "@/lib/domain/time";

export const metadata: Metadata = { title: "Leave approvals" };

export default async function AdminLeavePage() {
  await requireAdmin();
  const [pending, recent, agents] = await Promise.all([
    prisma.leaveRequest.findMany({ where: { status: "PENDING" }, include: { user: { include: { team: true } } }, orderBy: { startDate: "asc" } }),
    prisma.leaveRequest.findMany({ where: { status: { not: "PENDING" } }, include: { user: true, decidedBy: true }, orderBy: { updatedAt: "desc" }, take: 30 }),
    prisma.user.findMany({ where: { role: "USER", active: true }, include: { team: true }, orderBy: { name: "asc" } }),
  ]);
  // Pre-compute the rule-engine impact so the admin sees it before deciding.
  const impacts = await Promise.all(pending.map((l) => leaveImpact(l.userId, dbDateToISO(l.startDate), dbDateToISO(l.endDate), l.type)));

  return (
    <>
      <PageHeader title="Leave approvals" subtitle="Each request is checked against minimum coverage and the 40-hour rule before you decide." />
      <Card title={`Pending (${pending.length})`} className="mb-6">
        {pending.length === 0 ? <EmptyState title="No pending leave." /> : (
          <ul className="divide-y divide-slate-100">
            {pending.map((l, i) => {
              const s = dbDateToISO(l.startDate), e = dbDateToISO(l.endDate);
              return (
                <li key={l.id} className="py-4">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <strong>{l.user.name}</strong><Badge>{l.user.team?.displayName}</Badge>
                    <Badge tone="blue">{LEAVE_TYPES.find((t) => t.value === l.type)?.label}</Badge>
                    <span>{formatDateLabel(s)}{s !== e && ` – ${formatDateLabel(e)}`} · {datesBetween(s, e).length} day(s)</span>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">“{l.reason}”</p>
                  {impacts[i].length > 0 ? (
                    <ul className="mt-1 text-sm">{impacts[i].map((v, k) => <li key={k} className={v.severity === "error" ? "text-rose-700" : "text-amber-700"}>{v.severity === "error" ? "✖" : "⚠"} {v.message}</li>)}</ul>
                  ) : <p className="mt-1 text-sm text-emerald-700">✔ No coverage or hours issues.</p>}
                  <div className="mt-2 flex flex-wrap items-end gap-2">
                    <ActionForm action={decideLeaveAction} submitLabel="Approve" submitClass={`${btn.success} ${btn.small}`} inline>
                      <input type="hidden" name="id" value={l.id} /><input type="hidden" name="decision" value="approve" />
                      <input name="note" placeholder="Note (optional)" className={`${input} !w-44 !py-1`} />
                      {impacts[i].length > 0 && <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="acceptWarnings" /> accept warnings</label>}
                    </ActionForm>
                    <ActionForm action={decideLeaveAction} submitLabel="Reject" submitClass={`${btn.danger} ${btn.small}`} inline>
                      <input type="hidden" name="id" value={l.id} /><input type="hidden" name="decision" value="reject" />
                      <input name="note" placeholder="Reason" className={`${input} !w-44 !py-1`} />
                    </ActionForm>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
        <Card title="Record leave for an agent">
          <ActionForm action={recordLeaveAction} submitLabel="Record & approve">
            <div><label className={label} htmlFor="userId">Agent</label>
              <select id="userId" name="userId" className={input} required defaultValue=""><option value="" disabled>Choose…</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.name} · {a.team?.displayName}</option>)}</select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className={label} htmlFor="startDate">From</label><input id="startDate" name="startDate" type="date" defaultValue={todayIST()} className={input} required /></div>
              <div><label className={label} htmlFor="endDate">To</label><input id="endDate" name="endDate" type="date" defaultValue={todayIST()} className={input} required /></div>
            </div>
            <div><label className={label} htmlFor="type">Type</label><select id="type" name="type" className={input}>{LEAVE_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select></div>
            <div><label className={label} htmlFor="reason">Reason</label><input id="reason" name="reason" className={input} required /></div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="acceptWarnings" /> accept coverage warnings</label>
          </ActionForm>
        </Card>
        <Card title="Recent decisions">
          <Table>
            <thead><tr><th className={th}>Agent</th><th className={th}>Dates</th><th className={th}>Type</th><th className={th}>Status</th><th className={th}>By</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {recent.map((l) => (
                <tr key={l.id}>
                  <td className={td}>{l.user.name}<div className="text-xs text-slate-400">{l.reason}</div></td>
                  <td className={td}>{formatDateLabel(dbDateToISO(l.startDate))} – {formatDateLabel(dbDateToISO(l.endDate))}</td>
                  <td className={td}>{l.type}</td>
                  <td className={td}><Badge tone={REQUEST_STATUS[l.status].tone}>{REQUEST_STATUS[l.status].label}</Badge></td>
                  <td className={td}>{l.decidedBy?.name ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      </div>
    </>
  );
}
