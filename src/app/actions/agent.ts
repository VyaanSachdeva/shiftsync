"use server";
/**
 * Server Actions available to every signed-in user (agents): swaps, leave,
 * preferences, notifications. Each action re-checks the session.
 */
import { z } from "zod";
import { requireUser } from "@/server/auth/dal";
import { prisma } from "@/server/db";
import { fail, ok, type ActionResult } from "@/server/services/core";
import { cancelSwap, createSwap, respondSwap } from "@/server/services/swaps";
import { cancelLeave, requestLeave } from "@/server/services/leave";
import { isoToDbDate, todayIST, weekStartOf } from "@/lib/domain/time";
import { isoDate, parseForm, refreshAll } from "./util";

const SwapSchema = z.object({
  type: z.enum(["DAY", "WEEK"]),
  fromAssignmentId: z.string().min(1, "Choose your shift"),
  toUserId: z.string().min(1, "Choose a coworker"),
  toAssignmentId: z.string().optional(),
  reason: z.string().max(300).optional(),
});

export async function requestSwapAction(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = parseForm(SwapSchema, fd);
  if ("error" in parsed) return parsed.error;
  const r = await createSwap({ actorId: user.id, ...parsed.data, toAssignmentId: parsed.data.toAssignmentId || null });
  refreshAll();
  return r;
}

const IdSchema = z.object({ id: z.string().min(1) });
const RespondSchema = IdSchema.extend({ decision: z.enum(["accept", "decline"]) });

export async function respondSwapAction(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = parseForm(RespondSchema, fd);
  if ("error" in parsed) return parsed.error;
  const r = await respondSwap(parsed.data.id, user.id, parsed.data.decision === "accept");
  refreshAll();
  return r;
}

export async function cancelSwapAction(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = parseForm(IdSchema, fd);
  if ("error" in parsed) return parsed.error;
  const r = await cancelSwap(parsed.data.id, user.id);
  refreshAll();
  return r;
}

const LeaveSchema = z.object({
  startDate: isoDate,
  endDate: isoDate,
  type: z.enum(["CASUAL", "SICK", "EARNED", "UNPAID"]),
  reason: z.string().trim().min(1, "Add a reason").max(500),
});

export async function requestLeaveAction(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  if (user.role !== "USER") return fail("Only agents request leave here. Admins record leave from the Leave page.");
  const parsed = parseForm(LeaveSchema, fd);
  if ("error" in parsed) return parsed.error;
  const r = await requestLeave({ userId: user.id, ...parsed.data });
  refreshAll();
  return r;
}

export async function cancelLeaveAction(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = parseForm(IdSchema, fd);
  if ("error" in parsed) return parsed.error;
  const r = await cancelLeave(parsed.data.id, user.id);
  refreshAll();
  return r;
}

const PrefSchema = z.object({ weekStart: isoDate, pattern: z.enum(["UK_IST", "SPANISH_IST", "NONE"]) });

/** FR5: weekly timing preference (Ticketing only — Vouchers is always Morning). */
export async function setPreferenceAction(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = parseForm(PrefSchema, fd);
  if ("error" in parsed) return parsed.error;
  const { weekStart, pattern } = parsed.data;
  if (weekStartOf(weekStart) !== weekStart) return fail("Invalid week.");
  if (weekStart <= todayIST()) return fail("Preferences can only be set for upcoming weeks.");
  if (!user.teamId) return fail("You are not in a team.");
  const team = await prisma.team.findUniqueOrThrow({ where: { id: user.teamId } });
  if (pattern !== "NONE" && !team.allowedPatterns.includes(pattern)) {
    return fail(`${team.displayName} agents can't choose that timing.`);
  }
  const week = await prisma.week.upsert({ where: { weekStart: isoToDbDate(weekStart) }, create: { weekStart: isoToDbDate(weekStart) }, update: {} });
  if (week.status === "PUBLISHED") return fail("That week's roster is already published.");
  if (pattern === "NONE") {
    await prisma.preference.deleteMany({ where: { weekId: week.id, userId: user.id } });
    refreshAll();
    return ok("Preference cleared.");
  }
  // Upsert keeps the original createdAt so changing your mind doesn't lose
  // your first-come position… only if the pattern is unchanged.
  const existing = await prisma.preference.findUnique({ where: { weekId_userId: { weekId: week.id, userId: user.id } } });
  if (existing && existing.preferredPattern !== pattern) {
    await prisma.preference.delete({ where: { id: existing.id } });
  }
  await prisma.preference.upsert({
    where: { weekId_userId: { weekId: week.id, userId: user.id } },
    create: { weekId: week.id, userId: user.id, preferredPattern: pattern },
    update: {},
  });
  refreshAll();
  return ok("Preference saved. The admin's allocator will consider it when generating the roster.");
}

export async function markNotificationsReadAction(): Promise<void> {
  const user = await requireUser();
  await prisma.notification.updateMany({ where: { userId: user.id, readAt: null }, data: { readAt: new Date() } });
  refreshAll();
}
