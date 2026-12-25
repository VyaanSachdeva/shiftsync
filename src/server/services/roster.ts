/**
 * Roster service: generate a draft week, manual edits, publish/unpublish,
 * weekend-rotation bookkeeping. Business rules live in the pure modules
 * (src/lib/rules, src/lib/roster); this file only loads and saves data.
 */
import { prisma } from "../db";
import { generateRoster, type GeneratorAgent } from "@/lib/roster/generator";
import { hasErrors, validateChanges, validateWeek, type AssignmentChange } from "@/lib/rules/engine";
import {
  addDays, dbDateToISO, formatDateLabel, isoToDbDate, isWeekendDate, shiftInstants, weekDates,
} from "@/lib/domain/time";
import type { ISODate } from "@/lib/domain/types";
import { audit, fail, getSettings, loadAgents, loadTeamsAndTemplates, loadWeekContext, notify, ok, approvedLeavesBetween, type ActionResult } from "./core";

const toMessages = (vs: { severity: "error" | "warning"; message: string }[]) =>
  vs.map((v) => ({ severity: v.severity, message: v.message }));

/** Get the Week row, creating a DRAFT if needed. */
export async function ensureWeek(weekStart: ISODate) {
  return prisma.week.upsert({
    where: { weekStart: isoToDbDate(weekStart) },
    create: { weekStart: isoToDbDate(weekStart) },
    update: {},
  });
}

/** Weekend fairness inputs for each agent, from PUBLISHED weeks before `weekStart`. */
export async function weekendHistory(weekStart: ISODate, lookbackWeeks: number) {
  const from = addDays(weekStart, -7 * lookbackWeeks);
  const rows = await prisma.assignment.findMany({
    where: { isWeekend: true, week: { status: "PUBLISHED" }, date: { lt: isoToDbDate(weekStart) } },
    select: { userId: true, date: true, weekId: true },
  });
  const recent = new Map<string, Set<string>>();
  const last = new Map<string, ISODate>();
  for (const r of rows) {
    const d = dbDateToISO(r.date);
    if (d >= from) {
      const set = recent.get(r.userId) ?? new Set<string>();
      set.add(r.weekId);
      recent.set(r.userId, set);
    }
    if (!last.has(r.userId) || last.get(r.userId)! < d) last.set(r.userId, d);
  }
  return { recentCount: (id: string) => recent.get(id)?.size ?? 0, lastDate: (id: string) => last.get(id) ?? null };
}

/** FR4: generate (or regenerate) the DRAFT roster for a week. */
export async function generateDraft(weekStart: ISODate, actorId: string): Promise<ActionResult> {
  const week = await ensureWeek(weekStart);
  if (week.status === "PUBLISHED") return fail("This week is already published. Unpublish it first to regenerate.");

  const settings = await getSettings();
  const [agents, { teams, templates }, leaves, history] = await Promise.all([
    loadAgents(),
    loadTeamsAndTemplates(),
    approvedLeavesBetween(weekStart, addDays(weekStart, 6)),
    weekendHistory(weekStart, settings.weekendLookbackWeeks),
  ]);

  // Previous week (for stable timings and the ROTATION priority rule).
  const prevWeek = await prisma.week.findUnique({
    where: { weekStart: isoToDbDate(addDays(weekStart, -7)) },
    include: { weeklyTimings: { include: { template: true } }, preferences: true },
  });
  const prevTiming = new Map(prevWeek?.weeklyTimings.map((t) => [t.userId, t]) ?? []);
  const prevPref = new Map(prevWeek?.preferences.map((p) => [p.userId, p.preferredPattern]) ?? []);
  const preferences = await prisma.preference.findMany({ where: { weekId: week.id } });

  const genAgents: GeneratorAgent[] = agents.map((a) => {
    const pt = prevTiming.get(a.id);
    const pp = prevPref.get(a.id);
    return {
      id: a.id,
      name: a.name,
      teamId: a.teamId!,
      contractMinHours: a.contractMinHours,
      joinDate: dbDateToISO(a.joinDate),
      previousTemplateId: pt?.templateId ?? null,
      recentWeekendCount: history.recentCount(a.id),
      lastWeekendDate: history.lastDate(a.id),
      lastPreferenceHonoured: pp ? pt?.template.pattern === pp : null,
    };
  });

  const active = templates.filter((t) => t.active);
  const out = generateRoster({
    weekStart,
    agents: genAgents,
    teams: teams.map((t) => ({ id: t.id, name: t.name, displayName: t.displayName, allowedPatterns: t.allowedPatterns, allowNight: t.allowNight })),
    templates: active,
    preferences: preferences.map((p) => ({ userId: p.userId, pattern: p.preferredPattern, createdAt: p.createdAt })),
    approvedLeaves: leaves,
    settings: {
      minCoverageWeekday: settings.minCoverageWeekday,
      minCoverageWeekend: settings.minCoverageWeekend,
      leaveHoursPolicy: settings.leaveHoursPolicy,
      priorityRule: settings.priorityRule,
    },
  });

  const tpl = new Map(active.map((t) => [t.id, t]));
  await prisma.$transaction(async (tx) => {
    await tx.assignment.deleteMany({ where: { weekId: week.id } });
    await tx.weeklyTiming.deleteMany({ where: { weekId: week.id } });
    await tx.weeklyTiming.createMany({ data: out.weeklyTimings.map((t) => ({ weekId: week.id, ...t })) });
    await tx.assignment.createMany({
      data: out.assignments.map((a) => {
        const t = tpl.get(a.templateId)!;
        const { startUtc, endUtc } = shiftInstants(a.date, t.startTimeIST, t.endTimeIST);
        return { weekId: week.id, userId: a.userId, date: isoToDbDate(a.date), templateId: a.templateId, startUtc, endUtc, isWeekend: a.isWeekend, source: "AUTO" as const };
      }),
    });
    await tx.week.update({ where: { id: week.id }, data: { notes: out.notes } });
    await audit({
      actorId, action: "ROSTER_GENERATE", entity: "Week", entityId: week.id,
      change: { weekStart, assignments: out.assignments.length, weekendAgents: out.weekendUserIds.length, priorityRule: settings.priorityRule },
    }, tx);
  });

  const errors = out.violations.filter((v) => v.severity === "error").length;
  return ok(
    `Draft generated: ${out.assignments.length} shifts for ${out.weeklyTimings.length} agents` +
      (errors ? ` — ${errors} rule error(s) need fixing before publishing.` : "."),
    toMessages(out.violations),
  );
}

/** FR3: publish (Monday morning) — blocked while any rule error remains. */
export async function publishWeek(weekStart: ISODate, actorId: string): Promise<ActionResult> {
  const ctx = await loadWeekContext(weekStart);
  if (!ctx.weekId || ctx.assignments.length === 0) return fail("Generate the roster before publishing.");
  const week = await prisma.week.findUniqueOrThrow({ where: { id: ctx.weekId } });
  if (week.status === "PUBLISHED") return fail("This week is already published.");

  const violations = validateWeek(ctx);
  if (hasErrors(violations)) {
    return fail("The roster breaks client rules. Fix the errors below, then publish.", toMessages(violations.filter((v) => v.severity === "error")));
  }

  await prisma.$transaction(async (tx) => {
    await tx.week.update({ where: { id: week.id }, data: { status: "PUBLISHED", publishedAt: new Date(), publishedBy: actorId } });
    await audit({ actorId, action: "ROSTER_PUBLISH", entity: "Week", entityId: week.id, change: { weekStart, warnings: violations.length } }, tx);
  });
  await recomputeWeekendRotation();
  await notify(
    ctx.agents.map((a) => a.id),
    `Roster published for week of ${formatDateLabel(weekStart)}`,
    `The roster for the week starting ${formatDateLabel(weekStart)} is now published. Check your shifts in ShiftSync.`,
    `/my-shifts?week=${weekStart}`,
  );
  return ok(`Published. ${ctx.agents.length} agents have been notified.`, toMessages(violations));
}

export async function unpublishWeek(weekStart: ISODate, actorId: string, reason: string): Promise<ActionResult> {
  if (!reason.trim()) return fail("A reason is required to unpublish.");
  const week = await prisma.week.findUnique({ where: { weekStart: isoToDbDate(weekStart) } });
  if (!week || week.status !== "PUBLISHED") return fail("This week is not published.");
  await prisma.$transaction(async (tx) => {
    await tx.week.update({ where: { id: week.id }, data: { status: "DRAFT", publishedAt: null, publishedBy: null } });
    await audit({ actorId, action: "ROSTER_UNPUBLISH", entity: "Week", entityId: week.id, change: { weekStart }, reason }, tx);
  });
  await recomputeWeekendRotation();
  return ok("The week is back in draft and hidden from agents until you publish it again.");
}

/** Recompute WeekendRotation (all-time counts) from published assignments. */
export async function recomputeWeekendRotation() {
  const [agents, rows] = await Promise.all([
    loadAgents(),
    prisma.assignment.findMany({ where: { isWeekend: true, week: { status: "PUBLISHED" } }, select: { userId: true, weekId: true, date: true } }),
  ]);
  const weeks = new Map<string, Set<string>>();
  const last = new Map<string, Date>();
  for (const r of rows) {
    const s = weeks.get(r.userId) ?? new Set();
    s.add(r.weekId);
    weeks.set(r.userId, s);
    if (!last.has(r.userId) || last.get(r.userId)! < r.date) last.set(r.userId, r.date);
  }
  await prisma.$transaction(
    agents.map((a) =>
      prisma.weekendRotation.upsert({
        where: { userId: a.id },
        create: { userId: a.id, teamId: a.teamId!, weekendsWorkedCount: weeks.get(a.id)?.size ?? 0, lastWeekendDate: last.get(a.id) ?? null },
        update: { teamId: a.teamId!, weekendsWorkedCount: weeks.get(a.id)?.size ?? 0, lastWeekendDate: last.get(a.id) ?? null },
      }),
    ),
  );
}

/**
 * Apply validated assignment changes to the database (used by manual edits;
 * swaps and leave have their own flows). Keeps WeeklyTiming in sync.
 */
async function persistChanges(weekId: string, changes: AssignmentChange[], source: "MANUAL" | "SWAP") {
  const templates = new Map((await prisma.shiftTemplate.findMany()).map((t) => [t.id, t]));
  await prisma.$transaction(async (tx) => {
    for (const c of changes) {
      const date = isoToDbDate(c.date);
      if (c.kind === "remove") {
        await tx.assignment.deleteMany({ where: { userId: c.userId, date } });
        continue;
      }
      const t = templates.get(c.templateId)!;
      const { startUtc, endUtc } = shiftInstants(c.date, t.startTimeIST, t.endTimeIST);
      await tx.assignment.upsert({
        where: { userId_date: { userId: c.userId, date } },
        create: { weekId, userId: c.userId, date, templateId: t.id, startUtc, endUtc, isWeekend: isWeekendDate(c.date), source },
        update: { templateId: t.id, startUtc, endUtc, source },
      });
    }
    // Weekly timing = the (single) template the agent now works.
    for (const userId of new Set(changes.map((c) => c.userId))) {
      const first = await tx.assignment.findFirst({ where: { weekId, userId }, orderBy: { date: "asc" } });
      if (first) {
        await tx.weeklyTiming.upsert({
          where: { weekId_userId: { weekId, userId } },
          create: { weekId, userId, templateId: first.templateId },
          update: { templateId: first.templateId },
        });
      }
    }
  });
}

/**
 * Manual roster edit by an admin (FR7/FR13). Rule errors always block;
 * warnings (e.g. coverage) must be explicitly accepted. Every edit is
 * audited with the admin's reason.
 */
export async function manualEdit(input: {
  weekStart: ISODate;
  userId: string;
  date: ISODate | "WEEK"; // "WEEK" = change the agent's timing for the whole week
  templateId: string | null; // null = remove the shift
  reason: string;
  acceptWarnings: boolean;
  actorId: string;
}): Promise<ActionResult> {
  if (!input.reason.trim()) return fail("Please give a reason for the change (it is recorded in the audit log).");
  const ctx = await loadWeekContext(input.weekStart);
  const weekId = ctx.weekId ?? (await ensureWeek(input.weekStart)).id;
  const days = new Set(weekDates(input.weekStart));
  if (input.date !== "WEEK" && !days.has(input.date)) return fail("That date is not in this week.");
  const agent = ctx.agents.find((a) => a.id === input.userId);
  if (!agent) return fail("Unknown agent.");
  if (input.templateId && !ctx.templates.some((t) => t.id === input.templateId)) return fail("Unknown shift template.");

  let changes: AssignmentChange[];
  if (input.date === "WEEK") {
    if (!input.templateId) return fail("Choose a timing for the week.");
    const mine = ctx.assignments.filter((a) => a.userId === input.userId && days.has(a.date));
    if (mine.length === 0) return fail("The agent has no shifts this week to change.");
    changes = mine.map((a) => ({ kind: "set", userId: a.userId, date: a.date, templateId: input.templateId! }));
  } else {
    changes = [input.templateId
      ? { kind: "set", userId: input.userId, date: input.date, templateId: input.templateId }
      : { kind: "remove", userId: input.userId, date: input.date }];
  }

  const introduced = validateChanges(ctx, changes);
  if (hasErrors(introduced)) return fail("This change breaks client rules:", toMessages(introduced.filter((v) => v.severity === "error")));
  if (introduced.length > 0 && !input.acceptWarnings) {
    return fail("This change causes warnings. Tick “accept warnings” to save anyway.", toMessages(introduced));
  }

  const before = ctx.assignments.filter((a) => a.userId === input.userId && (input.date === "WEEK" ? days.has(a.date) : a.date === input.date));
  await persistChanges(weekId, changes, "MANUAL");
  await audit({
    actorId: input.actorId, action: "ASSIGNMENT_EDIT", entity: "Assignment", entityId: `${input.userId}:${input.date}`,
    change: { weekStart: input.weekStart, agent: agent.name, before, after: changes, acceptedWarnings: introduced.map((v) => v.message) },
    reason: input.reason,
  });

  const week = await prisma.week.findUniqueOrThrow({ where: { id: weekId } });
  if (week.status === "PUBLISHED") {
    await notify([input.userId], "Your roster was changed",
      `An admin changed your shift${input.date === "WEEK" ? "s for the week" : ` on ${formatDateLabel(input.date)}`} (week of ${formatDateLabel(input.weekStart)}). Reason: ${input.reason}`,
      `/my-shifts?week=${input.weekStart}`);
    await recomputeWeekendRotation();
  }
  return ok("Roster updated.", toMessages(introduced));
}
