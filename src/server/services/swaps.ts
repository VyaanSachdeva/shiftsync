/**
 * Shift swaps (FR6): requester → coworker accepts → rule engine validates →
 * admin approves. Swaps are only allowed between agents of the same team,
 * on published weeks, for shifts that haven't started yet.
 */
import { prisma } from "../db";
import { hasErrors, validateSwap, type SwapProposal } from "@/lib/rules/engine";
import { dbDateToISO, formatDateLabel, shiftInstants, todayIST } from "@/lib/domain/time";
import { adminIds, audit, fail, loadWeekContext, notify, ok, type ActionResult } from "./core";
import { recomputeWeekendRotation } from "./roster";

const msgs = (vs: { severity: "error" | "warning"; message: string }[]) => vs.map((v) => ({ severity: v.severity, message: v.message }));

async function loadSwap(id: string) {
  return prisma.swapRequest.findUnique({
    where: { id },
    include: {
      fromUser: true,
      toUser: true,
      fromAssignment: { include: { week: true, template: true } },
      toAssignment: { include: { template: true } },
    },
  });
}

type LoadedSwap = NonNullable<Awaited<ReturnType<typeof loadSwap>>>;

/** Re-run the rule engine for a stored swap (state may have changed since it was requested). */
async function revalidate(swap: LoadedSwap) {
  const weekStart = dbDateToISO(swap.fromAssignment.week.weekStart);
  const ctx = await loadWeekContext(weekStart);
  const proposal: SwapProposal = {
    type: swap.type,
    fromUserId: swap.fromUserId,
    toUserId: swap.toUserId,
    fromAssignment: { userId: swap.fromAssignment.userId, date: dbDateToISO(swap.fromAssignment.date), templateId: swap.fromAssignment.templateId },
    toAssignment: swap.toAssignment
      ? { userId: swap.toAssignment.userId, date: dbDateToISO(swap.toAssignment.date), templateId: swap.toAssignment.templateId }
      : null,
  };
  // The stored assignments must still belong to the original owners.
  if (swap.fromAssignment.userId !== swap.fromUserId || (swap.toAssignment && swap.toAssignment.userId !== swap.toUserId)) {
    return [{ rule: "UNKNOWN_REFERENCE" as const, severity: "error" as const, message: "One of these shifts has changed since the swap was requested." }];
  }
  return validateSwap(ctx, proposal);
}

export function describeSwap(swap: LoadedSwap): string {
  const d = formatDateLabel(dbDateToISO(swap.fromAssignment.date));
  if (swap.type === "WEEK") return `exchange weekly timings (week of ${formatDateLabel(dbDateToISO(swap.fromAssignment.week.weekStart))})`;
  if (swap.toAssignment) return `${swap.fromAssignment.template.name} on ${d} ↔ ${swap.toAssignment.template.name} on ${formatDateLabel(dbDateToISO(swap.toAssignment.date))}`;
  return `cover ${swap.fromAssignment.template.name} on ${d}`;
}

export async function createSwap(input: {
  actorId: string;
  type: "DAY" | "WEEK";
  fromAssignmentId: string;
  toUserId: string;
  toAssignmentId?: string | null;
  reason?: string;
}): Promise<ActionResult> {
  const from = await prisma.assignment.findUnique({ where: { id: input.fromAssignmentId }, include: { week: true } });
  if (!from || from.userId !== input.actorId) return fail("You can only offer your own shift.");
  if (from.week.status !== "PUBLISHED") return fail("Swaps are only possible on a published roster.");
  const today = todayIST();
  if (input.type === "DAY" && dbDateToISO(from.date) < today) return fail("That shift is in the past.");
  // Whole-week timing swaps only while neither agent has started a shift that week.
  if (input.type === "WEEK") {
    const started = await prisma.assignment.count({
      where: { weekId: from.weekId, userId: { in: [input.actorId, input.toUserId] }, startUtc: { lte: new Date() } },
    });
    if (started > 0) return fail("Timing swaps are only possible before either of you has started a shift that week.");
  }
  if (from.startUtc <= new Date() && input.type === "DAY") return fail("That shift has already started.");

  const [me, to] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: input.actorId }, include: { team: true } }),
    prisma.user.findUnique({ where: { id: input.toUserId }, include: { team: true } }),
  ]);
  if (!to || !to.active || to.role !== "USER") return fail("Choose a coworker to swap with.");
  // Explicit, friendly cross-team message (also enforced by the rule engine).
  if (me.teamId !== to.teamId) {
    return fail(`Swaps are only allowed within the same team: you are in ${me.team?.displayName}, ${to.name} is in ${to.team?.displayName}.`);
  }

  let toAssignmentId: string | null = null;
  if (input.type === "DAY" && input.toAssignmentId) {
    const ta = await prisma.assignment.findUnique({ where: { id: input.toAssignmentId } });
    if (!ta || ta.userId !== to.id) return fail("That shift doesn't belong to the selected coworker.");
    if (ta.weekId !== from.weekId) return fail("Both shifts must be in the same week.");
    if (ta.startUtc <= new Date()) return fail("The coworker's shift has already started.");
    toAssignmentId = ta.id;
  }

  const duplicate = await prisma.swapRequest.findFirst({
    where: { fromAssignmentId: from.id, status: { in: ["PENDING_PEER", "PENDING_ADMIN"] } },
  });
  if (duplicate) return fail("There is already an open swap request for this shift.");

  const swap = await prisma.swapRequest.create({
    data: {
      type: input.type, fromUserId: me.id, fromAssignmentId: from.id, toUserId: to.id, toAssignmentId,
      reason: input.reason?.trim() || null,
    },
  });
  const loaded = (await loadSwap(swap.id))!;
  const violations = await revalidate(loaded);
  if (hasErrors(violations)) {
    await prisma.swapRequest.delete({ where: { id: swap.id } });
    return fail("This swap isn't allowed:", msgs(violations.filter((v) => v.severity === "error")));
  }

  await notify([to.id], `${me.name} asked to swap with you`, `${me.name} would like to ${describeSwap(loaded)}. Open ShiftSync to accept or decline.`, "/swaps");
  return ok(`Swap request sent to ${to.name}.`, msgs(violations));
}

export async function respondSwap(swapId: string, actorId: string, accept: boolean): Promise<ActionResult> {
  const swap = await loadSwap(swapId);
  if (!swap || swap.toUserId !== actorId) return fail("Swap request not found.");
  if (swap.status !== "PENDING_PEER") return fail("This request is no longer waiting for you.");

  if (!accept) {
    await prisma.swapRequest.update({ where: { id: swapId }, data: { status: "DECLINED", decidedAt: new Date() } });
    await notify([swap.fromUserId], "Swap declined", `${swap.toUser.name} declined your swap request (${describeSwap(swap)}).`, "/swaps");
    return ok("Swap declined.");
  }
  const violations = await revalidate(swap);
  if (hasErrors(violations)) return fail("This swap is no longer valid:", msgs(violations.filter((v) => v.severity === "error")));

  await prisma.swapRequest.update({ where: { id: swapId }, data: { status: "PENDING_ADMIN" } });
  await notify([swap.fromUserId], "Swap accepted by coworker", `${swap.toUser.name} accepted your swap (${describeSwap(swap)}). It now needs admin approval.`, "/swaps");
  await notify(await adminIds(), "Swap waiting for approval", `${swap.fromUser.name} ↔ ${swap.toUser.name}: ${describeSwap(swap)}.`, "/admin/swaps");
  return ok("Accepted — sent to an admin for approval.", msgs(violations));
}

export async function cancelSwap(swapId: string, actorId: string): Promise<ActionResult> {
  const swap = await prisma.swapRequest.findUnique({ where: { id: swapId } });
  if (!swap || swap.fromUserId !== actorId) return fail("Swap request not found.");
  if (swap.status !== "PENDING_PEER" && swap.status !== "PENDING_ADMIN") return fail("This request can no longer be cancelled.");
  await prisma.swapRequest.update({ where: { id: swapId }, data: { status: "CANCELLED" } });
  return ok("Swap request cancelled.");
}

export async function decideSwap(swapId: string, actorId: string, approve: boolean, note: string): Promise<ActionResult> {
  const swap = await loadSwap(swapId);
  if (!swap) return fail("Swap request not found.");
  if (swap.status !== "PENDING_ADMIN") return fail("Only swaps accepted by the coworker can be decided.");

  if (!approve) {
    await prisma.swapRequest.update({ where: { id: swapId }, data: { status: "REJECTED", decisionNote: note || null, decidedById: actorId, decidedAt: new Date() } });
    await audit({ actorId, action: "SWAP_REJECT", entity: "SwapRequest", entityId: swapId, change: { swap: describeSwap(swap) }, reason: note });
    await notify([swap.fromUserId, swap.toUserId], "Swap rejected", `The swap ${describeSwap(swap)} was rejected by an admin.${note ? ` Note: ${note}` : ""}`, "/swaps");
    return ok("Swap rejected.");
  }

  const violations = await revalidate(swap);
  if (hasErrors(violations)) return fail("Can't approve — the swap now breaks client rules:", msgs(violations.filter((v) => v.severity === "error")));

  const fa = swap.fromAssignment;
  const ta = swap.toAssignment;
  await prisma.$transaction(async (tx) => {
    if (swap.type === "DAY") {
      if (!ta) {
        await tx.assignment.update({ where: { id: fa.id }, data: { userId: swap.toUserId, source: "SWAP" } });
      } else if (dbDateToISO(ta.date) === dbDateToISO(fa.date)) {
        // Same day: exchange the templates (avoids the one-shift-per-day constraint).
        await tx.assignment.update({ where: { id: fa.id }, data: { templateId: ta.templateId, startUtc: ta.startUtc, endUtc: ta.endUtc, source: "SWAP" } });
        await tx.assignment.update({ where: { id: ta.id }, data: { templateId: fa.templateId, startUtc: fa.startUtc, endUtc: fa.endUtc, source: "SWAP" } });
      } else {
        await tx.assignment.update({ where: { id: fa.id }, data: { userId: swap.toUserId, source: "SWAP" } });
        await tx.assignment.update({ where: { id: ta.id }, data: { userId: swap.fromUserId, source: "SWAP" } });
      }
    } else {
      // WEEK: exchange fixed weekly timings.
      const weekId = fa.weekId;
      const [mine, theirs] = await Promise.all([
        tx.assignment.findMany({ where: { weekId, userId: swap.fromUserId }, include: { template: true } }),
        tx.assignment.findMany({ where: { weekId, userId: swap.toUserId }, include: { template: true } }),
      ]);
      const myT = mine[0].template;
      const theirT = theirs[0].template;
      for (const [list, t] of [[mine, theirT], [theirs, myT]] as const) {
        for (const a of list) {
          const { startUtc, endUtc } = shiftInstants(dbDateToISO(a.date), t.startTimeIST, t.endTimeIST);
          await tx.assignment.update({ where: { id: a.id }, data: { templateId: t.id, startUtc, endUtc, source: "SWAP" } });
        }
      }
      await tx.weeklyTiming.updateMany({ where: { weekId, userId: swap.fromUserId }, data: { templateId: theirT.id } });
      await tx.weeklyTiming.updateMany({ where: { weekId, userId: swap.toUserId }, data: { templateId: myT.id } });
    }
    await tx.swapRequest.update({ where: { id: swapId }, data: { status: "APPROVED", decisionNote: note || null, decidedById: actorId, decidedAt: new Date() } });
    await audit({
      actorId, action: "SWAP_APPROVE", entity: "SwapRequest", entityId: swapId,
      change: { type: swap.type, from: swap.fromUser.name, to: swap.toUser.name, swap: describeSwap(swap), warnings: violations.map((v) => v.message) },
      reason: note || null,
    }, tx);
  });
  await recomputeWeekendRotation();
  await notify([swap.fromUserId, swap.toUserId], "Swap approved", `The swap ${describeSwap(swap)} was approved. Your roster has been updated.`, "/my-shifts");
  return ok("Swap approved and roster updated.", msgs(violations));
}
