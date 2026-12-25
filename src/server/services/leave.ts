/**
 * Leave requests (FR8): request → admin approve/reject. Approval is checked
 * against coverage and the 40-hour rule with the shared rule engine; on
 * approval the agent's shifts on those days are removed from the roster.
 */
import { prisma } from "../db";
import { hasErrors, validateLeave, type Violation } from "@/lib/rules/engine";
import { addDays, datesBetween, dbDateToISO, formatDateLabel, isoToDbDate, isValidISODate, todayIST, weekStartOf } from "@/lib/domain/time";
import type { ISODate, LeaveType } from "@/lib/domain/types";
import { adminIds, audit, fail, loadWeekContext, notify, ok, type ActionResult } from "./core";
import { recomputeWeekendRotation } from "./roster";

const MAX_LEAVE_DAYS = 31;
const MAX_BACKDATE_DAYS = 30; // e.g. sick leave recorded afterwards [ASSUMPTION]

function validateDates(start: string, end: string): string | null {
  if (!isValidISODate(start) || !isValidISODate(end)) return "Please choose valid dates.";
  if (end < start) return "The end date must be on or after the start date.";
  if (datesBetween(start, end).length > MAX_LEAVE_DAYS) return `Leave can be at most ${MAX_LEAVE_DAYS} days per request.`;
  if (start < addDays(todayIST(), -MAX_BACKDATE_DAYS)) return `Leave can't start more than ${MAX_BACKDATE_DAYS} days ago.`;
  return null;
}

async function overlapping(userId: string, start: ISODate, end: ISODate, excludeId?: string) {
  return prisma.leaveRequest.findFirst({
    where: {
      userId,
      id: excludeId ? { not: excludeId } : undefined,
      status: { in: ["PENDING", "APPROVED"] },
      startDate: { lte: isoToDbDate(end) },
      endDate: { gte: isoToDbDate(start) },
    },
  });
}

export async function requestLeave(input: { userId: string; startDate: string; endDate: string; type: LeaveType; reason: string }): Promise<ActionResult> {
  const err = validateDates(input.startDate, input.endDate);
  if (err) return fail(err);
  if (!input.reason.trim()) return fail("Please add a short reason.");
  if (await overlapping(input.userId, input.startDate, input.endDate)) return fail("You already have leave requested for some of these days.");

  const user = await prisma.user.findUniqueOrThrow({ where: { id: input.userId } });
  await prisma.leaveRequest.create({
    data: { userId: input.userId, startDate: isoToDbDate(input.startDate), endDate: isoToDbDate(input.endDate), type: input.type, reason: input.reason.trim() },
  });
  await notify(await adminIds(), "New leave request", `${user.name} requested ${input.type.toLowerCase()} leave ${formatDateLabel(input.startDate)} – ${formatDateLabel(input.endDate)}.`, "/admin/leave");
  return ok("Leave requested. You'll be notified when an admin decides.");
}

export async function cancelLeave(id: string, userId: string): Promise<ActionResult> {
  const leave = await prisma.leaveRequest.findUnique({ where: { id } });
  if (!leave || leave.userId !== userId) return fail("Leave request not found.");
  if (leave.status !== "PENDING") return fail("Only pending requests can be cancelled.");
  await prisma.leaveRequest.update({ where: { id }, data: { status: "CANCELLED" } });
  return ok("Leave request cancelled.");
}

/** Rule-engine impact of approving a leave, across every roster week it touches. */
export async function leaveImpact(userId: string, start: ISODate, end: ISODate, type: LeaveType): Promise<Violation[]> {
  const out: Violation[] = [];
  for (let ws = weekStartOf(start); ws <= end; ws = addDays(ws, 7)) {
    const ctx = await loadWeekContext(ws);
    if (!ctx.weekId) continue; // no roster yet: the generator will respect the leave
    out.push(...validateLeave(ctx, { userId, startDate: start, endDate: end, type }));
  }
  return out;
}

export async function decideLeave(input: { id: string; actorId: string; approve: boolean; note: string; acceptWarnings: boolean }): Promise<ActionResult> {
  const leave = await prisma.leaveRequest.findUnique({ where: { id: input.id }, include: { user: true } });
  if (!leave) return fail("Leave request not found.");
  if (leave.status !== "PENDING") return fail("This request has already been decided.");
  const start = dbDateToISO(leave.startDate);
  const end = dbDateToISO(leave.endDate);
  const range = `${formatDateLabel(start)} – ${formatDateLabel(end)}`;

  if (!input.approve) {
    await prisma.leaveRequest.update({ where: { id: leave.id }, data: { status: "REJECTED", decisionNote: input.note || null, decidedById: input.actorId, decidedAt: new Date() } });
    await audit({ actorId: input.actorId, action: "LEAVE_REJECT", entity: "LeaveRequest", entityId: leave.id, change: { agent: leave.user.name, range }, reason: input.note });
    await notify([leave.userId], "Leave rejected", `Your leave request for ${range} was rejected.${input.note ? ` Note: ${input.note}` : ""}`, "/leave");
    return ok("Leave rejected.");
  }

  const impact = await leaveImpact(leave.userId, start, end, leave.type);
  const view = impact.map((v) => ({ severity: v.severity, message: v.message }));
  if (hasErrors(impact)) return fail("Approving this leave would break client rules:", view.filter((v) => v.severity === "error"));
  if (impact.length > 0 && !input.acceptWarnings) return fail("Approving this leave causes warnings. Tick “accept warnings” to approve anyway.", view);

  const removed = await prisma.$transaction(async (tx) => {
    const shifts = await tx.assignment.findMany({
      where: { userId: leave.userId, date: { gte: leave.startDate, lte: leave.endDate } },
      include: { template: true },
    });
    await tx.assignment.deleteMany({ where: { id: { in: shifts.map((s) => s.id) } } });
    await tx.leaveRequest.update({ where: { id: leave.id }, data: { status: "APPROVED", decisionNote: input.note || null, decidedById: input.actorId, decidedAt: new Date() } });
    await audit({
      actorId: input.actorId, action: "LEAVE_APPROVE", entity: "LeaveRequest", entityId: leave.id,
      change: { agent: leave.user.name, range, type: leave.type, removedShifts: shifts.map((s) => `${dbDateToISO(s.date)} ${s.template.name}`), warnings: impact.map((v) => v.message) },
      reason: input.note || null,
    }, tx);
    return shifts.length;
  });
  await recomputeWeekendRotation();
  await notify([leave.userId], "Leave approved", `Your ${leave.type.toLowerCase()} leave for ${range} was approved.${input.note ? ` Note: ${input.note}` : ""}`, "/leave");
  return ok(`Leave approved${removed ? ` — ${removed} shift(s) removed from the roster` : ""}.`, view);
}

/** Admin records leave on an agent's behalf (e.g. sick call) and approves it. */
export async function adminRecordLeave(input: { actorId: string; userId: string; startDate: string; endDate: string; type: LeaveType; reason: string; acceptWarnings: boolean }): Promise<ActionResult> {
  const err = validateDates(input.startDate, input.endDate);
  if (err) return fail(err);
  if (!input.reason.trim()) return fail("Please add a reason.");
  if (await overlapping(input.userId, input.startDate, input.endDate)) return fail("The agent already has leave on some of these days.");
  const impact = await leaveImpact(input.userId, input.startDate, input.endDate, input.type);
  if (hasErrors(impact)) return fail("This leave would break client rules:", impact.filter((v) => v.severity === "error").map((v) => ({ severity: v.severity, message: v.message })));
  if (impact.length > 0 && !input.acceptWarnings) {
    return fail("Recording this leave causes warnings. Tick “accept warnings” to continue.", impact.map((v) => ({ severity: v.severity, message: v.message })));
  }
  const leave = await prisma.leaveRequest.create({
    data: { userId: input.userId, startDate: isoToDbDate(input.startDate), endDate: isoToDbDate(input.endDate), type: input.type, reason: input.reason.trim() },
  });
  return decideLeave({ id: leave.id, actorId: input.actorId, approve: true, note: "Recorded by admin", acceptWarnings: true });
}
