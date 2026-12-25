/**
 * ShiftSync rule engine — pure functions, no I/O.
 *
 * The same checks are used by the roster generator, manual roster edits,
 * swap validation and leave approval, so a rule is enforced identically
 * everywhere. Every violation carries a human-readable message.
 *
 * Client rules (from the client interview):
 *  R1 TEAM_SHIFT     Vouchers = Morning only; Ticketing = never night
 *  R2 FIXED_TIMING   one shift timing per agent for the whole week
 *  R3 MIN_HOURS      weekly hours >= contract minimum (40h)
 *  R4 LEAVE_CLASH    no shift on a day with approved leave
 *  R5 COVERAGE       minimum agents per shift per day           [values TBD]
 *  R6 WEEKDAYS       every agent works every weekday (unless on leave)
 *  R7 SAME_TEAM_SWAP swaps only between agents of the same team
 *  R8 DOUBLE_BOOKING at most one shift per agent per day
 */
import {
  datesBetween,
  formatDateLabel,
  isWeekendDate,
  LEAVE_DAY_CREDIT_MINUTES,
  templatePaidMinutes,
  weekDates,
} from "../domain/time";
import {
  PATTERN_LABEL,
  type DomainAgent,
  type DomainAssignment,
  type DomainLeave,
  type DomainTeam,
  type DomainTemplate,
  type ISODate,
  type WeekContext,
} from "../domain/types";

export type RuleCode =
  | "TEAM_SHIFT"
  | "FIXED_TIMING"
  | "MIN_HOURS"
  | "LEAVE_CLASH"
  | "COVERAGE"
  | "WEEKDAYS"
  | "SAME_TEAM_SWAP"
  | "DOUBLE_BOOKING"
  | "UNKNOWN_REFERENCE";

export type Severity = "error" | "warning";

export interface Violation {
  rule: RuleCode;
  severity: Severity;
  message: string;
  userId?: string;
  date?: ISODate;
  templateId?: string;
}

/** Stable key used to diff violations before/after a change. */
export function violationKey(v: Violation): string {
  return [v.rule, v.userId ?? "", v.date ?? "", v.templateId ?? ""].join("|");
}

export const hasErrors = (vs: Violation[]) => vs.some((v) => v.severity === "error");

// ---------------------------------------------------------------------------
// Lookup helpers
// ---------------------------------------------------------------------------

function index<T extends { id: string }>(items: T[]): Map<string, T> {
  return new Map(items.map((i) => [i.id, i]));
}

/** Approved leave dates for a user (as a Set of ISO dates). */
export function leaveDatesFor(userId: string, leaves: DomainLeave[]): Map<ISODate, DomainLeave> {
  const out = new Map<ISODate, DomainLeave>();
  for (const l of leaves) {
    if (l.userId !== userId) continue;
    for (const date of datesBetween(l.startDate, l.endDate)) out.set(date, l);
  }
  return out;
}

// ---------------------------------------------------------------------------
// R1 — team / shift compatibility (single assignment)
// ---------------------------------------------------------------------------

/**
 * Can an agent of `team` work `template`? Returns null if allowed, otherwise
 * a violation explaining why.
 */
export function checkTeamShift(
  agent: DomainAgent,
  team: DomainTeam,
  template: DomainTemplate,
  date?: ISODate,
): Violation | null {
  const when = date ? ` on ${formatDateLabel(date)}` : "";
  if (template.isNight && !team.allowNight) {
    return {
      rule: "TEAM_SHIFT",
      severity: "error",
      message: `${team.displayName} agents can't be scheduled on night shifts — "${template.name}"${when} for ${agent.name}.`,
      userId: agent.id,
      date,
      templateId: template.id,
    };
  }
  if (!team.allowedPatterns.includes(template.pattern)) {
    const allowed = team.allowedPatterns.map((p) => PATTERN_LABEL[p]).join(" or ");
    return {
      rule: "TEAM_SHIFT",
      severity: "error",
      message: `${agent.name} (${team.displayName}) can only work ${allowed} shifts — "${template.name}"${when} is not allowed.`,
      userId: agent.id,
      date,
      templateId: template.id,
    };
  }
  return null;
}

/** Templates a team may be scheduled on. */
export function eligibleTemplates(team: DomainTeam, templates: DomainTemplate[]): DomainTemplate[] {
  return templates.filter(
    (t) => team.allowedPatterns.includes(t.pattern) && (team.allowNight || !t.isNight),
  );
}

// ---------------------------------------------------------------------------
// R7 — same-team swaps
// ---------------------------------------------------------------------------

export function checkSameTeam(
  from: DomainAgent,
  to: DomainAgent,
  teams: DomainTeam[],
): Violation | null {
  if (from.id === to.id) {
    return { rule: "SAME_TEAM_SWAP", severity: "error", message: "You can't swap a shift with yourself.", userId: from.id };
  }
  if (from.teamId !== to.teamId) {
    const byId = index(teams);
    const a = byId.get(from.teamId)?.displayName ?? "another team";
    const b = byId.get(to.teamId)?.displayName ?? "another team";
    return {
      rule: "SAME_TEAM_SWAP",
      severity: "error",
      message: `Swaps are only allowed within the same team: ${from.name} is in ${a}, ${to.name} is in ${b}.`,
      userId: from.id,
    };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Hours
// ---------------------------------------------------------------------------

export interface HoursSummary {
  scheduledMinutes: number;
  leaveCreditMinutes: number;
  requiredMinutes: number;
  totalMinutes: number; // scheduled + leave credit
  meetsMinimum: boolean;
}

/**
 * Weekly hours for one agent, applying the configured leave policy:
 *  - COUNT:  each approved *paid* leave weekday credits 8h; unpaid leave
 *            reduces the requirement pro rata (approved absence is excused).
 *  - EXCUSE: every approved leave weekday reduces the requirement pro rata.
 * [ASSUMPTION — confirm with client]
 */
export function weeklyHours(ctx: WeekContext, userId: string): HoursSummary {
  const agent = ctx.agents.find((a) => a.id === userId);
  const templates = index(ctx.templates);
  const days = new Set(weekDates(ctx.weekStart));
  const scheduledMinutes = ctx.assignments
    .filter((a) => a.userId === userId && days.has(a.date))
    .reduce((sum, a) => {
      const t = templates.get(a.templateId);
      return sum + (t ? templatePaidMinutes(t) : 0);
    }, 0);

  const leave = leaveDatesFor(userId, ctx.approvedLeaves);
  let paidLeaveWeekdays = 0;
  let excusedWeekdays = 0;
  for (const date of days) {
    const l = leave.get(date);
    if (!l || isWeekendDate(date)) continue;
    if (ctx.settings.leaveHoursPolicy === "COUNT" && l.type !== "UNPAID") paidLeaveWeekdays++;
    else excusedWeekdays++;
  }

  const contractMinutes = (agent?.contractMinHours ?? 40) * 60;
  const requiredMinutes = Math.round((contractMinutes * (5 - excusedWeekdays)) / 5);
  const leaveCreditMinutes = paidLeaveWeekdays * LEAVE_DAY_CREDIT_MINUTES;
  const totalMinutes = scheduledMinutes + leaveCreditMinutes;
  return {
    scheduledMinutes,
    leaveCreditMinutes,
    requiredMinutes,
    totalMinutes,
    meetsMinimum: totalMinutes >= requiredMinutes,
  };
}

export const fmtHours = (minutes: number) => {
  const h = minutes / 60;
  return Number.isInteger(h) ? `${h}h` : `${h.toFixed(1)}h`;
};

// ---------------------------------------------------------------------------
// Whole-week validation
// ---------------------------------------------------------------------------

/**
 * Validate a full roster week against every rule. Returns all violations,
 * errors first. An empty array means the roster is publishable.
 */
export function validateWeek(ctx: WeekContext): Violation[] {
  const out: Violation[] = [];
  const agents = index(ctx.agents);
  const teams = index(ctx.teams);
  const templates = index(ctx.templates);
  const dates = weekDates(ctx.weekStart);
  const inWeek = new Set(dates);
  const weekAssignments = ctx.assignments.filter((a) => inWeek.has(a.date));

  // Group assignments by agent.
  const byUser = new Map<string, DomainAssignment[]>();
  for (const a of weekAssignments) {
    if (!agents.has(a.userId) || !templates.has(a.templateId)) {
      out.push({
        rule: "UNKNOWN_REFERENCE",
        severity: "error",
        message: `Assignment on ${formatDateLabel(a.date)} refers to an unknown agent or shift template.`,
        userId: a.userId,
        date: a.date,
      });
      continue;
    }
    const list = byUser.get(a.userId) ?? [];
    list.push(a);
    byUser.set(a.userId, list);
  }

  for (const agent of ctx.agents) {
    const team = teams.get(agent.teamId);
    const mine = (byUser.get(agent.id) ?? []).sort((x, y) => (x.date < y.date ? -1 : 1));
    const leave = leaveDatesFor(agent.id, ctx.approvedLeaves);

    // R8 double booking
    const seen = new Set<ISODate>();
    for (const a of mine) {
      if (seen.has(a.date)) {
        out.push({
          rule: "DOUBLE_BOOKING",
          severity: "error",
          message: `${agent.name} has more than one shift on ${formatDateLabel(a.date)}.`,
          userId: agent.id,
          date: a.date,
        });
      }
      seen.add(a.date);
    }

    // R1 team/shift + R4 leave clash
    for (const a of mine) {
      const t = templates.get(a.templateId)!;
      if (team) {
        const v = checkTeamShift(agent, team, t, a.date);
        if (v) out.push(v);
      }
      if (leave.has(a.date)) {
        out.push({
          rule: "LEAVE_CLASH",
          severity: "error",
          message: `${agent.name} has approved leave on ${formatDateLabel(a.date)} but is scheduled to work.`,
          userId: agent.id,
          date: a.date,
        });
      }
    }

    // R2 fixed timing for the whole week
    const timingIds = [...new Set(mine.map((a) => a.templateId))];
    if (timingIds.length > 1) {
      const names = timingIds.map((id) => templates.get(id)!.name).join(" and ");
      out.push({
        rule: "FIXED_TIMING",
        severity: "error",
        message: `${agent.name} must keep one shift timing all week, but is scheduled on ${names}.`,
        userId: agent.id,
      });
    }

    // R6 every weekday (unless on approved leave)
    for (const date of dates) {
      if (isWeekendDate(date) || leave.has(date)) continue;
      if (!seen.has(date)) {
        out.push({
          rule: "WEEKDAYS",
          severity: "error",
          message: `${agent.name} has no shift on ${formatDateLabel(date)} (every agent works every weekday).`,
          userId: agent.id,
          date,
        });
      }
    }

    // R3 minimum weekly hours
    const hours = weeklyHours(ctx, agent.id);
    if (!hours.meetsMinimum) {
      out.push({
        rule: "MIN_HOURS",
        severity: "error",
        message: `${agent.name} is scheduled for ${fmtHours(hours.totalMinutes)} this week — below the ${fmtHours(hours.requiredMinutes)} contract minimum.`,
        userId: agent.id,
      });
    }
  }

  // R5 minimum coverage per shift template per day, for every template in use.
  const activeTemplates = [...new Set(weekAssignments.map((a) => a.templateId))]
    .map((id) => templates.get(id))
    .filter((t): t is DomainTemplate => !!t);
  for (const t of activeTemplates) {
    for (const date of dates) {
      const min = isWeekendDate(date) ? ctx.settings.minCoverageWeekend : ctx.settings.minCoverageWeekday;
      const count = weekAssignments.filter((a) => a.date === date && a.templateId === t.id).length;
      if (count < min) {
        out.push({
          rule: "COVERAGE",
          severity: "warning",
          message: `Only ${count} agent${count === 1 ? "" : "s"} on ${t.name} on ${formatDateLabel(date)} (minimum ${min}).`,
          date,
          templateId: t.id,
        });
      }
    }
  }

  return out.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "error" ? -1 : 1));
}

/** Violations present in `after` that were not present in `before`. */
export function newViolations(before: Violation[], after: Violation[]): Violation[] {
  const existing = new Set(before.map(violationKey));
  return after.filter((v) => !existing.has(violationKey(v)));
}

// ---------------------------------------------------------------------------
// Change validation (manual edit, swap, leave)
// ---------------------------------------------------------------------------

export type AssignmentChange =
  | { kind: "set"; userId: string; date: ISODate; templateId: string }
  | { kind: "remove"; userId: string; date: ISODate };

/** Apply manual edits to a list of assignments (pure). */
export function applyChanges(assignments: DomainAssignment[], changes: AssignmentChange[]): DomainAssignment[] {
  let list = [...assignments];
  for (const c of changes) {
    list = list.filter((a) => !(a.userId === c.userId && a.date === c.date));
    if (c.kind === "set") list.push({ userId: c.userId, date: c.date, templateId: c.templateId });
  }
  return list;
}

/** Validate a set of manual edits; returns only violations the edits introduce. */
export function validateChanges(ctx: WeekContext, changes: AssignmentChange[]): Violation[] {
  const before = validateWeek(ctx);
  const after = validateWeek({ ...ctx, assignments: applyChanges(ctx.assignments, changes) });
  return newViolations(before, after);
}

export interface SwapProposal {
  type: "DAY" | "WEEK";
  fromUserId: string;
  toUserId: string;
  /** DAY: the requester's shift being given away. WEEK: any shift of the requester that week. */
  fromAssignment: DomainAssignment;
  /** DAY only: the coworker's shift taken in exchange (optional = simple cover). */
  toAssignment?: DomainAssignment | null;
}

/**
 * Apply a swap to the assignment list (pure).
 *  DAY:  coworker takes the requester's shift; if `toAssignment` is given the
 *        requester takes the coworker's shift in return.
 *  WEEK: the two agents exchange their fixed weekly timing (every day they
 *        work keeps its date, the template is exchanged).
 */
export function applySwap(assignments: DomainAssignment[], swap: SwapProposal, weekStart: ISODate): DomainAssignment[] {
  if (swap.type === "DAY") {
    const { fromAssignment: fa, toAssignment: ta } = swap;
    // Remove the shifts that change hands, then append the new owners'
    // copies. Appending (not replacing) means that if the coworker already
    // works that day the result is a DOUBLE_BOOKING violation, not a silent
    // overwrite.
    const list = assignments.filter(
      (a) =>
        !(a.userId === swap.fromUserId && a.date === fa.date) &&
        !(ta && a.userId === swap.toUserId && a.date === ta.date),
    );
    list.push({ userId: swap.toUserId, date: fa.date, templateId: fa.templateId });
    if (ta) list.push({ userId: swap.fromUserId, date: ta.date, templateId: ta.templateId });
    return list;
  }

  // WEEK swap
  const days = new Set(weekDates(weekStart));
  const timingOf = (userId: string) => assignments.find((a) => a.userId === userId && days.has(a.date))?.templateId;
  const fromTiming = timingOf(swap.fromUserId);
  const toTiming = timingOf(swap.toUserId);
  return assignments.map((a) => {
    if (!days.has(a.date)) return a;
    if (a.userId === swap.fromUserId && toTiming) return { ...a, templateId: toTiming };
    if (a.userId === swap.toUserId && fromTiming) return { ...a, templateId: fromTiming };
    return a;
  });
}

/**
 * Validate a swap request. Cross-team swaps are rejected immediately with a
 * clear message; otherwise the swap is simulated and any violation it would
 * introduce is returned.
 */
export function validateSwap(ctx: WeekContext, swap: SwapProposal): Violation[] {
  const from = ctx.agents.find((a) => a.id === swap.fromUserId);
  const to = ctx.agents.find((a) => a.id === swap.toUserId);
  if (!from || !to) {
    return [{ rule: "UNKNOWN_REFERENCE", severity: "error", message: "Swap refers to an unknown agent." }];
  }
  const team = checkSameTeam(from, to, ctx.teams);
  if (team) return [team];

  if (swap.type === "DAY") {
    if (swap.fromAssignment.userId !== from.id) {
      return [{ rule: "UNKNOWN_REFERENCE", severity: "error", message: "You can only offer your own shift." }];
    }
    if (swap.toAssignment && swap.toAssignment.userId !== to.id) {
      return [{ rule: "UNKNOWN_REFERENCE", severity: "error", message: "The requested shift doesn't belong to that coworker." }];
    }
    if (swap.toAssignment && swap.toAssignment.date === swap.fromAssignment.date && swap.toAssignment.templateId === swap.fromAssignment.templateId) {
      return [{ rule: "UNKNOWN_REFERENCE", severity: "error", message: "Both shifts are identical — there is nothing to swap." }];
    }
  } else {
    const days = new Set(weekDates(ctx.weekStart));
    const t1 = ctx.assignments.find((a) => a.userId === from.id && days.has(a.date))?.templateId;
    const t2 = ctx.assignments.find((a) => a.userId === to.id && days.has(a.date))?.templateId;
    if (!t1 || !t2) {
      return [{ rule: "UNKNOWN_REFERENCE", severity: "error", message: "Both agents need shifts this week to swap timings." }];
    }
    if (t1 === t2) {
      return [{ rule: "UNKNOWN_REFERENCE", severity: "error", message: "You both already have the same timing this week — nothing to swap." }];
    }
  }

  const before = validateWeek(ctx);
  const after = validateWeek({ ...ctx, assignments: applySwap(ctx.assignments, swap, ctx.weekStart) });
  return newViolations(before, after);
}

/**
 * Validate approving a leave request: the agent's shifts on the leave days
 * are removed and the leave is added; returns violations that introduces
 * (typically coverage warnings).
 */
export function validateLeave(ctx: WeekContext, leave: DomainLeave): Violation[] {
  const leaveDays = new Set(datesBetween(leave.startDate, leave.endDate));
  const before = validateWeek(ctx);
  const after = validateWeek({
    ...ctx,
    assignments: ctx.assignments.filter((a) => !(a.userId === leave.userId && leaveDays.has(a.date))),
    approvedLeaves: [...ctx.approvedLeaves, leave],
  });
  return newViolations(before, after);
}
