import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { Badge, btn, Card, EmptyState, input, PageHeader } from "@/components/ui";
import { SWAP_STATUS } from "@/components/labels";
import { requireAdmin } from "@/server/auth/dal";
import { prisma } from "@/server/db";
import { describeSwap } from "@/server/services/swaps";
import { decideSwapAction } from "@/app/actions/admin";
import { formatDateTime } from "@/lib/domain/time";

export const metadata: Metadata = { title: "Swap approvals" };

const include = { fromUser: { include: { team: true } }, toUser: true, fromAssignment: { include: { week: true, template: true } }, toAssignment: { include: { template: true } } } as const;

export default async function AdminSwapsPage() {
  await requireAdmin();
  const [pending, waitingPeer, history] = await Promise.all([
    prisma.swapRequest.findMany({ where: { status: "PENDING_ADMIN" }, include, orderBy: { createdAt: "asc" } }),
    prisma.swapRequest.findMany({ where: { status: "PENDING_PEER" }, include, orderBy: { createdAt: "asc" } }),
    prisma.swapRequest.findMany({ where: { status: { in: ["APPROVED", "REJECTED", "DECLINED", "CANCELLED"] } }, include, orderBy: { updatedAt: "desc" }, take: 30 }),
  ]);
  return (
    <>
      <PageHeader title="Swap approvals" subtitle="Swaps accepted by both agents. The rule engine re-checks each swap when you approve." />
      <Card title={`Waiting for you (${pending.length})`} className="mb-6">
        {pending.length === 0 ? <EmptyState title="Nothing to approve." /> : (
          <ul className="divide-y divide-slate-100">
            {pending.map((s) => (
              <li key={s.id} className="py-4">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <strong>{s.fromUser.name}</strong> → <strong>{s.toUser.name}</strong>
                  <Badge>{s.fromUser.team?.displayName}</Badge><Badge tone="indigo">{s.type === "WEEK" ? "Timing swap" : "Shift swap"}</Badge>
                </div>
                <p className="mt-1 text-sm text-slate-700">{describeSwap(s)}</p>
                {s.reason && <p className="text-sm text-slate-500">Reason: “{s.reason}”</p>}
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  <ActionForm action={decideSwapAction} submitLabel="Approve" submitClass={`${btn.success} ${btn.small}`} inline>
                    <input type="hidden" name="id" value={s.id} /><input type="hidden" name="decision" value="approve" />
                    <input name="note" placeholder="Note (optional)" className={`${input} !w-48 !py-1`} maxLength={300} />
                  </ActionForm>
                  <ActionForm action={decideSwapAction} submitLabel="Reject" submitClass={`${btn.danger} ${btn.small}`} inline>
                    <input type="hidden" name="id" value={s.id} /><input type="hidden" name="decision" value="reject" />
                    <input name="note" placeholder="Reason" className={`${input} !w-48 !py-1`} maxLength={300} />
                  </ActionForm>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={`Waiting for coworker (${waitingPeer.length})`}>
          {waitingPeer.length === 0 ? <p className="text-sm text-slate-500">None.</p> : (
            <ul className="space-y-2 text-sm">{waitingPeer.map((s) => <li key={s.id}>{s.fromUser.name} → {s.toUser.name}: {describeSwap(s)}</li>)}</ul>
          )}
        </Card>
        <Card title="Recent decisions">
          {history.length === 0 ? <p className="text-sm text-slate-500">None yet.</p> : (
            <ul className="space-y-2 text-sm">
              {history.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>{s.fromUser.name} → {s.toUser.name}: {describeSwap(s)}</span>
                  <span className="flex items-center gap-2"><Badge tone={SWAP_STATUS[s.status].tone}>{SWAP_STATUS[s.status].label}</Badge><span className="text-xs text-slate-400">{formatDateTime(s.updatedAt)}</span></span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
