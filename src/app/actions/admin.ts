"use server";
/**
 * Admin-only Server Actions. Every action starts with requireAdmin(), so the
 * role is enforced on the server regardless of what the UI shows.
 */
import { z } from "zod";
import { DateTime } from "luxon";
import { hashPassword, requireAdmin } from "@/server/auth/dal";
import { prisma } from "@/server/db";
import { audit, fail, ok, type ActionResult } from "@/server/services/core";
import { generateDraft, manualEdit, publishWeek, unpublishWeek } from "@/server/services/roster";
import { decideSwap } from "@/server/services/swaps";
import { adminRecordLeave, decideLeave } from "@/server/services/leave";
import { correctAttendance, releaseCorrection, syncAttendance, syncRecent } from "@/server/services/attendance";
import { parseZoomActivityCsv } from "@/lib/attendance/csv";
import { dbDateToISO, IST, isoToDbDate, isValidHHmm, shiftInstants, weekStartOf } from "@/lib/domain/time";
import { checkbox, isoDate, parseForm, refreshAll } from "./util";

const Week = z.object({ weekStart: isoDate.refine((d) => weekStartOf(d) === d, "Must be a Monday") });

// ---------------------------------------------------------------- roster

export async function generateRosterAction(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  const parsed = parseForm(Week, fd);
  if ("error" in parsed) return parsed.error;
  const r = await generateDraft(parsed.data.weekStart, admin.id);
  refreshAll();
  return r;
}

export async function publishRosterAction(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  const parsed = parseForm(Week, fd);
  if ("error" in parsed) return parsed.error;
  const r = await publishWeek(parsed.data.weekStart, admin.id);
  refreshAll();
  return r;
}

export async function unpublishRosterAction(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  const parsed = parseForm(Week.extend({ reason: z.string().trim().min(1, "Give a reason").max(300) }), fd);
  if ("error" in parsed) return parsed.error;
  const r = await unpublishWeek(parsed.data.weekStart, admin.id, parsed.data.reason);
  refreshAll();
  return r;
}

const EditSchema = Week.extend({
  userId: z.string().min(1, "Choose an agent"),
  date: z.union([isoDate, z.literal("WEEK")]),
  templateId: z.string(), // "" = remove
  reason: z.string().trim().min(1, "Give a reason").max(300),
  acceptWarnings: checkbox,
});

export async function editAssignmentAction(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  const parsed = parseForm(EditSchema, fd);
  if ("error" in parsed) return parsed.error;
  const d = parsed.data;
  const r = await manualEdit({ weekStart: d.weekStart, userId: d.userId, date: d.date, templateId: d.templateId || null, reason: d.reason, acceptWarnings: d.acceptWarnings, actorId: admin.id });
  refreshAll();
  return r;
}

// ---------------------------------------------------------------- swaps & leave

const Decide = z.object({ id: z.string().min(1), decision: z.enum(["approve", "reject"]), note: z.string().max(300).optional(), acceptWarnings: checkbox });

export async function decideSwapAction(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  const parsed = parseForm(Decide, fd);
  if ("error" in parsed) return parsed.error;
  const r = await decideSwap(parsed.data.id, admin.id, parsed.data.decision === "approve", parsed.data.note ?? "");
  refreshAll();
  return r;
}

export async function decideLeaveAction(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  const parsed = parseForm(Decide, fd);
  if ("error" in parsed) return parsed.error;
  const r = await decideLeave({ id: parsed.data.id, actorId: admin.id, approve: parsed.data.decision === "approve", note: parsed.data.note ?? "", acceptWarnings: parsed.data.acceptWarnings });
  refreshAll();
  return r;
}

const RecordLeave = z.object({
  userId: z.string().min(1, "Choose an agent"),
  startDate: isoDate,
  endDate: isoDate,
  type: z.enum(["CASUAL", "SICK", "EARNED", "UNPAID"]),
  reason: z.string().trim().min(1, "Add a reason").max(500),
  acceptWarnings: checkbox,
});

export async function recordLeaveAction(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  const parsed = parseForm(RecordLeave, fd);
  if ("error" in parsed) return parsed.error;
  const r = await adminRecordLeave({ actorId: admin.id, ...parsed.data });
  refreshAll();
  return r;
}

// ---------------------------------------------------------------- attendance

export async function syncNowAction(_p: ActionResult | null, _fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  const r = await syncRecent(admin.id);
  refreshAll();
  return { ok: r.ok, message: r.message };
}

export async function uploadCsvAction(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Choose a CSV file.");
  if (file.size > 4 * 1024 * 1024) return fail("The file is larger than 4 MB.");
  const parsed = parseZoomActivityCsv(await file.text());
  if (parsed.events.length === 0) return fail(parsed.errors[0] ?? "No activity rows found.", parsed.errors.slice(0, 10).map((m) => ({ severity: "error" as const, message: m })));

  // Recalculate only the IST dates the file covers.
  const days = parsed.events.map((e) => DateTime.fromJSDate(e.time).setZone(IST).toFormat("yyyy-MM-dd")).sort();
  // Unless the admin confirms the file covers every agent, only agents that
  // appear in it are updated (a partial export must not mark others absent).
  const coversAll = fd.get("coversAll") === "on";
  const summary = await syncAttendance({ from: days[0], to: days[days.length - 1], source: "CSV", events: parsed.events, onlyListedAgents: !coversAll, actorId: admin.id });
  refreshAll();
  return ok(
    `Imported ${parsed.events.length} activity rows (${days[0]} → ${days[days.length - 1]}); updated ${summary.updated} shift(s)` +
      (summary.skippedManual ? `, kept ${summary.skippedManual} manual correction(s)` : "") + ".",
    parsed.errors.slice(0, 10).map((m) => ({ severity: "warning" as const, message: m })),
  );
}

const timeOrEmpty = z.string().refine((v) => v === "" || isValidHHmm(v), "Use HH:mm");
const Correct = z.object({
  assignmentId: z.string().min(1),
  status: z.enum(["PRESENT", "LATE", "EARLY_LEAVE", "ABSENT", "ON_LEAVE", "PENDING"]),
  first: timeOrEmpty,
  last: timeOrEmpty,
  reason: z.string().trim().min(1, "A reason is required").max(300),
});

export async function correctAttendanceAction(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  const parsed = parseForm(Correct, fd);
  if ("error" in parsed) return parsed.error;
  const a = await prisma.assignment.findUnique({ where: { id: parsed.data.assignmentId } });
  if (!a) return fail("Shift not found.");
  // Times are entered in IST relative to the shift's date (overnight aware).
  const date = dbDateToISO(a.date);
  const toInstant = (hhmm: string) => {
    if (!hhmm) return null;
    const t = shiftInstants(date, hhmm, hhmm).startUtc;
    // If the time is before the shift start by > 6h, assume it is the next day (overnight shifts).
    return t.getTime() < a.startUtc.getTime() - 6 * 3600000 ? new Date(t.getTime() + 86400000) : t;
  };
  const r = await correctAttendance({
    assignmentId: a.id, status: parsed.data.status, firstActivity: toInstant(parsed.data.first), lastActivity: toInstant(parsed.data.last),
    reason: parsed.data.reason, actorId: admin.id,
  });
  refreshAll();
  return r;
}

export async function releaseCorrectionAction(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  const parsed = parseForm(z.object({ assignmentId: z.string().min(1), reason: z.string().trim().min(1, "A reason is required") }), fd);
  if ("error" in parsed) return parsed.error;
  const r = await releaseCorrection(parsed.data.assignmentId, admin.id, parsed.data.reason);
  refreshAll();
  return r;
}

// ---------------------------------------------------------------- users

const UserSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(2, "Enter a name").max(100),
  email: z.email("Enter a valid email").transform((v) => v.toLowerCase()),
  zoomEmail: z.union([z.literal(""), z.email("Enter a valid Zoom email")]).transform((v) => (v ? v.toLowerCase() : null)),
  role: z.enum(["USER", "ADMIN"]),
  teamId: z.string(),
  joinDate: isoDate,
  contractMinHours: z.coerce.number().int().min(1).max(80),
  password: z.string().max(200).optional(),
  active: checkbox,
});

export async function saveUserAction(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  const parsed = parseForm(UserSchema, fd);
  if ("error" in parsed) return parsed.error;
  const d = parsed.data;
  if (d.role === "USER" && !d.teamId) return fail("Agents must belong to a team.");
  if (d.password && d.password.length < 8) return fail("Passwords must be at least 8 characters.");
  if (!d.id && !d.password) return fail("Set an initial password for the new user.");
  if (d.id === admin.id && (d.role !== "ADMIN" || !d.active)) return fail("You can't remove your own admin access.");

  const clash = await prisma.user.findFirst({
    where: { id: d.id ? { not: d.id } : undefined, OR: [{ email: d.email }, ...(d.zoomEmail ? [{ zoomEmail: d.zoomEmail }] : [])] },
  });
  if (clash) return fail("Another user already uses that email or Zoom email.");

  const data = {
    name: d.name, email: d.email, zoomEmail: d.zoomEmail, role: d.role, teamId: d.role === "USER" ? d.teamId : d.teamId || null,
    joinDate: isoToDbDate(d.joinDate), contractMinHours: d.contractMinHours, active: d.id ? d.active : true,
    ...(d.password ? { passwordHash: await hashPassword(d.password) } : {}),
  };
  if (d.id) {
    const before = await prisma.user.findUniqueOrThrow({ where: { id: d.id } });
    await prisma.user.update({ where: { id: d.id }, data });
    await audit({
      actorId: admin.id, action: "USER_UPDATE", entity: "User", entityId: d.id,
      change: {
        before: { name: before.name, email: before.email, role: before.role, teamId: before.teamId, active: before.active, contractMinHours: before.contractMinHours },
        after: { name: data.name, email: data.email, role: data.role, teamId: data.teamId, active: data.active, contractMinHours: data.contractMinHours, passwordReset: !!d.password },
      },
    });
    refreshAll();
    return ok("User updated.");
  }
  const created = await prisma.user.create({ data: { ...data, passwordHash: data.passwordHash! } });
  await audit({ actorId: admin.id, action: "USER_CREATE", entity: "User", entityId: created.id, change: { name: created.name, email: created.email, role: created.role, teamId: created.teamId } });
  refreshAll();
  return ok(`User ${created.name} created.`);
}

// ---------------------------------------------------------------- teams & templates

const TemplateSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(2).max(60),
  pattern: z.enum(["MORNING", "UK_IST", "SPANISH_IST"]),
  startTimeIST: z.string().refine(isValidHHmm, "Use HH:mm"),
  endTimeIST: z.string().refine(isValidHHmm, "Use HH:mm"),
  breakMinutes: z.coerce.number().int().min(0).max(180),
  isNight: checkbox,
  active: checkbox,
});

export async function saveTemplateAction(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  const parsed = parseForm(TemplateSchema, fd);
  if ("error" in parsed) return parsed.error;
  const { id, ...data } = parsed.data;
  const clash = await prisma.shiftTemplate.findFirst({ where: { name: data.name, id: id ? { not: id } : undefined } });
  if (clash) return fail("A template with that name already exists.");
  if (id) {
    const used = await prisma.assignment.count({ where: { templateId: id, startUtc: { gt: new Date() } } });
    const before = await prisma.shiftTemplate.findUniqueOrThrow({ where: { id } });
    if (used > 0 && (before.startTimeIST !== data.startTimeIST || before.endTimeIST !== data.endTimeIST)) {
      return fail(`This template is used by ${used} upcoming shift(s). Create a new template instead of changing its times.`);
    }
    await prisma.shiftTemplate.update({ where: { id }, data });
    await audit({ actorId: admin.id, action: "TEMPLATE_UPDATE", entity: "ShiftTemplate", entityId: id, change: { before, after: data } });
  } else {
    const t = await prisma.shiftTemplate.create({ data: { ...data, active: true } });
    await audit({ actorId: admin.id, action: "TEMPLATE_CREATE", entity: "ShiftTemplate", entityId: t.id, change: data });
  }
  refreshAll();
  return ok("Shift template saved.");
}

const TeamSchema = z.object({
  id: z.string().min(1),
  displayName: z.string().trim().min(2).max(40),
  MORNING: checkbox,
  UK_IST: checkbox,
  SPANISH_IST: checkbox,
  allowNight: checkbox,
});

export async function saveTeamAction(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  const parsed = parseForm(TeamSchema, fd);
  if ("error" in parsed) return parsed.error;
  const d = parsed.data;
  const allowedPatterns = (["MORNING", "UK_IST", "SPANISH_IST"] as const).filter((p) => d[p]);
  if (allowedPatterns.length === 0) return fail("Allow at least one timing pattern.");
  const before = await prisma.team.findUniqueOrThrow({ where: { id: d.id } });
  await prisma.team.update({ where: { id: d.id }, data: { displayName: d.displayName, allowedPatterns, allowNight: d.allowNight } });
  await audit({ actorId: admin.id, action: "TEAM_UPDATE", entity: "Team", entityId: d.id, change: { before, after: { displayName: d.displayName, allowedPatterns, allowNight: d.allowNight } } });
  refreshAll();
  return ok("Team rules saved. They apply to new generations, edits and swaps.");
}

// ---------------------------------------------------------------- settings

const SettingsSchema = z.object({
  graceMinutes: z.coerce.number().int().min(0).max(120),
  absentAfterMinutes: z.coerce.number().int().min(15).max(600),
  earlyLeaveMinutes: z.coerce.number().int().min(0).max(240),
  minCoverageWeekday: z.coerce.number().int().min(0).max(30),
  minCoverageWeekend: z.coerce.number().int().min(0).max(30),
  priorityRule: z.enum(["SENIORITY", "ROTATION", "FIRST_COME"]),
  leaveHoursPolicy: z.enum(["COUNT", "EXCUSE"]),
  weekendLookbackWeeks: z.coerce.number().int().min(1).max(52),
  zoomSyncInterval: z.coerce.number().int().min(5).max(1440),
});

export async function saveSettingsAction(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  const parsed = parseForm(SettingsSchema, fd);
  if ("error" in parsed) return parsed.error;
  if (parsed.data.absentAfterMinutes <= parsed.data.graceMinutes) return fail("“Absent after” must be longer than the grace period.");
  const before = await prisma.settings.upsert({ where: { id: "global" }, create: { id: "global" }, update: {} });
  await prisma.settings.update({ where: { id: "global" }, data: parsed.data });
  await audit({ actorId: admin.id, action: "SETTINGS_UPDATE", entity: "Settings", entityId: "global", change: { before, after: parsed.data } });
  refreshAll();
  return ok("Settings saved.");
}
