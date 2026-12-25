/**
 * Attendance (FR9): derive each shift's status from Zoom Workplace activity
 * (API, CSV upload or demo mock), plus admin corrections with audit log.
 */
import { prisma } from "../db";
import { activityForShift, computeAttendance, type ActivityEvent } from "@/lib/attendance/status";
import { mockActivity } from "@/lib/attendance/mock";
import { addDays, datesBetween, dbDateToISO, isoToDbDate, todayIST } from "@/lib/domain/time";
import type { AttendanceStatus, ISODate } from "@/lib/domain/types";
import { approvedLeavesBetween, audit, fail, getSettings, ok, type ActionResult } from "./core";
import { fetchZoomActivity, zoomMode } from "./zoom";

export type SyncSource = "ZOOM_API" | "CSV" | "MOCK";

export interface SyncSummary {
  source: SyncSource;
  from: ISODate;
  to: ISODate;
  shifts: number;
  updated: number;
  skippedManual: number;
  counts: Partial<Record<AttendanceStatus, number>>;
}

/**
 * Recalculate attendance for every started shift in [from, to] (IST dates)
 * on published weeks. Records corrected by an admin are never overwritten.
 */
export async function syncAttendance(opts: {
  from: ISODate;
  to: ISODate;
  source: SyncSource;
  events?: ActivityEvent[]; // required for CSV
  /** CSV: only recalculate agents whose email appears in the file. */
  onlyListedAgents?: boolean;
  actorId?: string | null;
  now?: Date;
}): Promise<SyncSummary> {
  const now = opts.now ?? new Date();
  const settings = await getSettings();
  const assignments = await prisma.assignment.findMany({
    where: {
      date: { gte: isoToDbDate(opts.from), lte: isoToDbDate(opts.to) },
      startUtc: { lte: now },
      week: { status: "PUBLISHED" },
    },
    include: { user: { select: { email: true, zoomEmail: true } }, attendance: true },
  });

  let events = opts.events ?? [];
  if (opts.source === "ZOOM_API") {
    // Zoom report dates are UTC dates; widen by a day each side so shifts
    // near midnight are fully covered.
    events = await fetchZoomActivity(addDays(opts.from, -1), addDays(opts.to, 1));
  } else if (opts.source === "MOCK") {
    events = mockActivity(
      assignments.map((a) => ({ assignmentId: a.id, email: a.user.zoomEmail ?? a.user.email, startUtc: a.startUtc, endUtc: a.endUtc })),
      now,
    );
  }

  const leaves = await approvedLeavesBetween(opts.from, opts.to);
  const onLeave = new Set(leaves.flatMap((l) => datesBetween(l.startDate, l.endDate).map((d) => `${l.userId}|${d}`)));
  const rules = { graceMinutes: settings.graceMinutes, absentAfterMinutes: settings.absentAfterMinutes, earlyLeaveMinutes: settings.earlyLeaveMinutes };

  const summary: SyncSummary = { source: opts.source, from: opts.from, to: opts.to, shifts: 0, updated: 0, skippedManual: 0, counts: {} };
  const writes = [];
  const listed = new Set(events.map((e) => e.email.trim().toLowerCase()));
  for (const a of assignments) {
    if (opts.onlyListedAgents && !listed.has((a.user.zoomEmail ?? a.user.email).toLowerCase())) continue;
    if (a.attendance?.manualOverride) {
      summary.skippedManual++;
      continue;
    }
    const email = a.user.zoomEmail ?? a.user.email;
    const activity = activityForShift(events, email, a.startUtc, a.endUtc);
    const result = computeAttendance({
      startUtc: a.startUtc, endUtc: a.endUtc, ...activity, onLeave: onLeave.has(`${a.userId}|${dbDateToISO(a.date)}`), now, rules,
    });
    summary.shifts++;
    summary.counts[result.status] = (summary.counts[result.status] ?? 0) + 1;
    summary.updated++;
    const data = { ...activity, ...result, source: opts.source };
    writes.push(prisma.attendanceLog.upsert({ where: { assignmentId: a.id }, create: { assignmentId: a.id, ...data }, update: data }));
  }
  // Batched in chunks to keep transactions small.
  for (let i = 0; i < writes.length; i += 100) await prisma.$transaction(writes.slice(i, i + 100));

  await audit({ actorId: opts.actorId ?? null, action: "ATTENDANCE_SYNC", entity: "AttendanceLog", entityId: `${opts.from}..${opts.to}`, change: summary });
  return summary;
}

/** Which automatic source to use (API if credentials exist, else demo mock). */
export function automaticSource(): SyncSource | null {
  const mode = zoomMode();
  return mode === "api" ? "ZOOM_API" : mode === "mock" ? "MOCK" : null;
}

/** Cron / "Sync now": yesterday and today in IST. */
export async function syncRecent(actorId: string | null = null): Promise<ActionResult & { summary?: SyncSummary }> {
  const source = automaticSource();
  if (!source) return fail("Zoom sync is not configured. Add Zoom credentials (or set ZOOM_MOCK=true for a demo), or upload a CSV export.");
  try {
    const today = todayIST();
    const summary = await syncAttendance({ from: addDays(today, -1), to: today, source, actorId });
    return { ...ok(`Synced ${summary.updated} shift(s) from ${source === "MOCK" ? "demo data" : "Zoom"}.`), summary };
  } catch (err) {
    console.error("[zoom-sync]", err);
    return fail(`Zoom sync failed: ${(err as Error).message}`);
  }
}

const STATUSES: AttendanceStatus[] = ["PRESENT", "LATE", "EARLY_LEAVE", "ABSENT", "ON_LEAVE", "PENDING"];

/** Admin correction (FR9/FR13): always requires a reason; locks the record from auto-sync. */
export async function correctAttendance(input: {
  assignmentId: string;
  status: string;
  firstActivity: Date | null;
  lastActivity: Date | null;
  reason: string;
  actorId: string;
}): Promise<ActionResult> {
  if (!input.reason.trim()) return fail("A reason is required for attendance corrections.");
  if (!STATUSES.includes(input.status as AttendanceStatus)) return fail("Choose a valid status.");
  if (input.firstActivity && input.lastActivity && input.lastActivity < input.firstActivity) return fail("Last activity must be after first activity.");
  const a = await prisma.assignment.findUnique({ where: { id: input.assignmentId }, include: { attendance: true, user: true } });
  if (!a) return fail("Shift not found.");

  const workedMinutes = input.firstActivity && input.lastActivity ? Math.round((input.lastActivity.getTime() - input.firstActivity.getTime()) / 60000) : 0;
  const lateMinutes = input.status === "LATE" && input.firstActivity ? Math.max(0, Math.round((input.firstActivity.getTime() - a.startUtc.getTime()) / 60000)) : 0;
  const earlyLeaveMinutes = input.status === "EARLY_LEAVE" && input.lastActivity ? Math.max(0, Math.round((a.endUtc.getTime() - input.lastActivity.getTime()) / 60000)) : 0;
  const data = {
    status: input.status as AttendanceStatus,
    firstActivity: input.firstActivity,
    lastActivity: input.lastActivity,
    workedMinutes, lateMinutes, earlyLeaveMinutes,
    source: "MANUAL" as const,
    manualOverride: true,
    note: input.reason.trim(),
  };
  await prisma.$transaction(async (tx) => {
    const saved = await tx.attendanceLog.upsert({ where: { assignmentId: a.id }, create: { assignmentId: a.id, ...data }, update: data });
    await audit({
      actorId: input.actorId, action: "ATTENDANCE_CORRECT", entity: "AttendanceLog", entityId: saved.id,
      change: {
        agent: a.user.name, date: dbDateToISO(a.date),
        before: a.attendance ? { status: a.attendance.status, firstActivity: a.attendance.firstActivity, lastActivity: a.attendance.lastActivity, source: a.attendance.source } : null,
        after: { status: data.status, firstActivity: data.firstActivity, lastActivity: data.lastActivity },
      },
      reason: input.reason,
    }, tx);
  });
  return ok("Attendance corrected.");
}

/** Remove the manual lock so the next sync recalculates from Zoom. */
export async function releaseCorrection(assignmentId: string, actorId: string, reason: string): Promise<ActionResult> {
  if (!reason.trim()) return fail("A reason is required.");
  const log = await prisma.attendanceLog.findUnique({ where: { assignmentId } });
  if (!log || !log.manualOverride) return fail("This record has no manual correction.");
  await prisma.attendanceLog.update({ where: { assignmentId }, data: { manualOverride: false } });
  await audit({ actorId, action: "ATTENDANCE_UNLOCK", entity: "AttendanceLog", entityId: log.id, change: { status: log.status }, reason });
  return ok("Correction released — the next sync will recalculate this shift.");
}
