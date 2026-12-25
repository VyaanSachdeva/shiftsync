/**
 * Attendance status calculation — pure.
 *
 * Inputs are a scheduled shift (UTC instants) and the agent's first/last
 * Zoom Workplace activity for that shift. Rules [ASSUMPTIONS, configurable]:
 *  - On approved leave                         → ON_LEAVE
 *  - No activity, still within absent window   → PENDING
 *  - No activity after start + absentAfter     → ABSENT
 *  - First activity later than start + absentAfter → ABSENT
 *  - First activity later than start + grace   → LATE
 *  - Shift over and last activity more than earlyLeaveMinutes before end
 *                                              → EARLY_LEAVE
 *  - Otherwise                                 → PRESENT
 * LATE takes precedence over EARLY_LEAVE; both minute counts are recorded.
 */
import { minutesBetween } from "../domain/time";
import type { AttendanceStatus } from "../domain/types";

export interface AttendanceRules {
  graceMinutes: number;
  absentAfterMinutes: number;
  earlyLeaveMinutes: number;
}

export interface AttendanceInput {
  startUtc: Date;
  endUtc: Date;
  firstActivity: Date | null;
  lastActivity: Date | null;
  onLeave: boolean;
  now: Date;
  rules: AttendanceRules;
}

export interface AttendanceResult {
  status: AttendanceStatus;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  workedMinutes: number;
}

export function computeAttendance(input: AttendanceInput): AttendanceResult {
  const { startUtc, endUtc, firstActivity, lastActivity, onLeave, now, rules } = input;
  const none: AttendanceResult = { status: "PENDING", lateMinutes: 0, earlyLeaveMinutes: 0, workedMinutes: 0 };

  if (onLeave) return { ...none, status: "ON_LEAVE" };

  if (!firstActivity) {
    const absentAt = startUtc.getTime() + rules.absentAfterMinutes * 60000;
    return { ...none, status: now.getTime() >= absentAt ? "ABSENT" : "PENDING" };
  }

  const last = lastActivity && lastActivity > firstActivity ? lastActivity : firstActivity;
  const lateMinutes = Math.max(0, minutesBetween(startUtc, firstActivity));
  const shiftOver = now.getTime() >= endUtc.getTime();
  const earlyBy = Math.max(0, minutesBetween(last, endUtc));
  const earlyLeaveMinutes = shiftOver && earlyBy > rules.earlyLeaveMinutes ? earlyBy : 0;
  const workedMinutes = Math.max(0, minutesBetween(firstActivity, last));

  let status: AttendanceStatus = "PRESENT";
  if (lateMinutes > rules.absentAfterMinutes) status = "ABSENT";
  else if (lateMinutes > rules.graceMinutes) status = "LATE";
  else if (earlyLeaveMinutes > 0) status = "EARLY_LEAVE";

  return { status, lateMinutes: lateMinutes > rules.graceMinutes ? lateMinutes : 0, earlyLeaveMinutes, workedMinutes };
}

/** A single activity event from Zoom (sign-in, sign-out, call …). */
export interface ActivityEvent {
  email: string;
  time: Date;
  type?: string;
}

/** Minutes before shift start / after shift end that still count as activity for that shift. */
export const ACTIVITY_WINDOW_MINUTES = 180;

/**
 * First and last activity for one shift from a list of events, considering
 * only events inside [start - window, end + window].
 */
export function activityForShift(
  events: ActivityEvent[],
  email: string,
  startUtc: Date,
  endUtc: Date,
  windowMinutes = ACTIVITY_WINDOW_MINUTES,
): { firstActivity: Date | null; lastActivity: Date | null } {
  const from = startUtc.getTime() - windowMinutes * 60000;
  const to = endUtc.getTime() + windowMinutes * 60000;
  const target = email.trim().toLowerCase();
  let first: number | null = null;
  let last: number | null = null;
  for (const e of events) {
    if (e.email.trim().toLowerCase() !== target) continue;
    const t = e.time.getTime();
    if (t < from || t > to) continue;
    if (first === null || t < first) first = t;
    if (last === null || t > last) last = t;
  }
  return {
    firstActivity: first === null ? null : new Date(first),
    lastActivity: last === null ? null : new Date(last),
  };
}
