import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { Badge, btn, Card, EmptyState, input, label, PageHeader, Table, td, th } from "@/components/ui";
import { LEAVE_TYPES, REQUEST_STATUS } from "@/components/labels";
import { requireUser } from "@/server/auth/dal";
import { prisma } from "@/server/db";
import { cancelLeaveAction, requestLeaveAction } from "@/app/actions/agent";
import { addDays, datesBetween, dbDateToISO, formatDateLabel, todayIST } from "@/lib/domain/time";

export const metadata: Metadata = { title: "Leave" };

export default async function LeavePage() {
  const user = await requireUser();
  const leaves = await prisma.leaveRequest.findMany({ where: { userId: user.id }, orderBy: { startDate: "desc" }, take: 50 });
  const tomorrow = addDays(todayIST(), 1);
  return (
    <>
      <PageHeader title="Leave" subtitle="Request leave; an admin checks it against shift coverage before approving." />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <Card title="Request leave">
          {user.role !== "USER" ? <p className="text-sm text-slate-500">Admins record leave for agents from Admin → Leave.</p> : (
            <ActionForm action={requestLeaveAction} submitLabel="Request leave">
              <div className="grid grid-cols-2 gap-3">
                <div><label className={label} htmlFor="startDate">From</label><input id="startDate" name="startDate" type="date" required defaultValue={tomorrow} className={input} /></div>
                <div><label className={label} htmlFor="endDate">To</label><input id="endDate" name="endDate" type="date" required defaultValue={tomorrow} className={input} /></div>
              </div>
              <div>
                <label className={label} htmlFor="type">Type</label>
                <select id="type" name="type" className={input}>{LEAVE_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select>
              </div>
              <div><label className={label} htmlFor="reason">Reason</label><textarea id="reason" name="reason" required maxLength={500} rows={3} className={input} /></div>
            </ActionForm>
          )}
        </Card>
        <Card title="Your leave">
          {leaves.length === 0 ? <EmptyState title="No leave requests yet." /> : (
            <Table>
              <thead><tr><th className={th}>Dates</th><th className={th}>Type</th><th className={th}>Status</th><th className={th}></th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {leaves.map((l) => {
                  const s = dbDateToISO(l.startDate), e = dbDateToISO(l.endDate);
                  return (
                    <tr key={l.id}>
                      <td className={td}>
                        {formatDateLabel(s)}{s !== e && ` – ${formatDateLabel(e)}`}
                        <div className="text-xs text-slate-400">{datesBetween(s, e).length} day(s) · {l.reason}</div>
                        {l.decisionNote && <div className="text-xs text-slate-500">Admin: {l.decisionNote}</div>}
                      </td>
                      <td className={td}>{LEAVE_TYPES.find((t) => t.value === l.type)?.label}</td>
                      <td className={td}><Badge tone={REQUEST_STATUS[l.status].tone}>{REQUEST_STATUS[l.status].label}</Badge></td>
                      <td className={td}>
                        {l.status === "PENDING" && (
                          <ActionForm action={cancelLeaveAction} submitLabel="Cancel" submitClass={`${btn.secondary} ${btn.small}`} inline>
                            <input type="hidden" name="id" value={l.id} />
                          </ActionForm>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </Card>
      </div>
    </>
  );
}
