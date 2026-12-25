import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { Badge, btn, Card, EmptyState, PageHeader } from "@/components/ui";
import { SWAP_STATUS } from "@/components/labels";
import { requireUser } from "@/server/auth/dal";
import { prisma } from "@/server/db";
import { describeSwap } from "@/server/services/swaps";
import { cancelSwapAction, respondSwapAction } from "@/app/actions/agent";
import { dbDateToISO, formatDateLabel, formatDateTime } from "@/lib/domain/time";
import { SwapForm } from "./swap-form";

export const metadata: Metadata = { title: "Swaps" };


const include = { fromUser: true, toUser: true, fromAssignment: { include: { week: true, template: true } }, toAssignment: { include: { template: true } } } as const;

export default async function SwapsPage() {
  const user = await requireUser();
  const now = new Date();
  const [mine, coworkers, theirs, incoming, outgoing] = await Promise.all([
    prisma.assignment.findMany({ where: { userId: user.id, startUtc: { gt: now }, week: { status: "PUBLISHED" } }, include: { template: true, week: true }, orderBy: { startUtc: "asc" } }),
    prisma.user.findMany({ where: { role: "USER", active: true, id: { not: user.id } }, include: { team: true }, orderBy: { name: "asc" } }),
    prisma.assignment.findMany({ where: { user: { teamId: user.teamId ?? "-" }, userId: { not: user.id }, startUtc: { gt: now }, week: { status: "PUBLISHED" } }, include: { template: true, week: true }, orderBy: { startUtc: "asc" } }),
    prisma.swapRequest.findMany({ where: { toUserId: user.id }, include, orderBy: { createdAt: "desc" }, take: 30 }),
    prisma.swapRequest.findMany({ where: { fromUserId: user.id }, include, orderBy: { createdAt: "desc" }, take: 30 }),
  ]);
  const opt = (a: (typeof mine)[number]) => ({ id: a.id, userId: a.userId, weekStart: dbDateToISO(a.week.weekStart), label: `${formatDateLabel(dbDateToISO(a.date))} · ${a.template.name} ${a.template.startTimeIST}–${a.template.endTimeIST}${a.isWeekend ? " · weekend" : ""}` });

  return (
    <>
      <PageHeader title="Shift swaps" subtitle="Swap with a coworker in your own team. Your coworker accepts, then an admin approves." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Request a swap">
          {user.role !== "USER" ? <p className="text-sm text-slate-500">Only agents can request swaps.</p> : (
            <SwapForm
              myShifts={mine.map(opt)}
              theirShifts={theirs.map(opt)}
              coworkers={coworkers.map((c) => ({ id: c.id, name: c.name, team: c.team?.displayName ?? "", sameTeam: c.teamId === user.teamId }))}
            />
          )}
        </Card>
        <div className="space-y-6">
          <Card title="Requests to you">
            {incoming.length === 0 ? <EmptyState title="No swap requests for you." /> : (
              <ul className="divide-y divide-slate-100">
                {incoming.map((s) => (
                  <li key={s.id} className="py-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span><strong>{s.fromUser.name}</strong> wants to {describeSwap(s)}</span>
                      <Badge tone={SWAP_STATUS[s.status].tone}>{SWAP_STATUS[s.status].label}</Badge>
                    </div>
                    {s.reason && <p className="mt-1 text-slate-500">“{s.reason}”</p>}
                    {s.status === "PENDING_PEER" && (
                      <div className="mt-2 flex gap-2">
                        <ActionForm action={respondSwapAction} submitLabel="Accept" submitClass={`${btn.success} ${btn.small}`} inline>
                          <input type="hidden" name="id" value={s.id} /><input type="hidden" name="decision" value="accept" />
                        </ActionForm>
                        <ActionForm action={respondSwapAction} submitLabel="Decline" submitClass={`${btn.secondary} ${btn.small}`} inline>
                          <input type="hidden" name="id" value={s.id} /><input type="hidden" name="decision" value="decline" />
                        </ActionForm>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Your requests">
            {outgoing.length === 0 ? <EmptyState title="You haven't requested any swaps." /> : (
              <ul className="divide-y divide-slate-100">
                {outgoing.map((s) => (
                  <li key={s.id} className="py-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>With <strong>{s.toUser.name}</strong>: {describeSwap(s)}</span>
                      <Badge tone={SWAP_STATUS[s.status].tone}>{SWAP_STATUS[s.status].label}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-slate-400">Requested {formatDateTime(s.createdAt)}{s.decisionNote ? ` · Admin note: ${s.decisionNote}` : ""}</p>
                    {(s.status === "PENDING_PEER" || s.status === "PENDING_ADMIN") && (
                      <ActionForm action={cancelSwapAction} submitLabel="Cancel request" submitClass={`${btn.secondary} ${btn.small} mt-2`} inline>
                        <input type="hidden" name="id" value={s.id} />
                      </ActionForm>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
