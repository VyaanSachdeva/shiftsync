/**
 * Core services shared across features: settings, audit log, notifications
 * (in-app + email) and loading a roster week into the rule-engine format.
 */
import nodemailer, { type Transporter } from "nodemailer";
import { prisma } from "../db";
import type { Prisma } from "@/generated/prisma/client";
import { addDays, dbDateToISO, isoToDbDate } from "@/lib/domain/time";
import type { DomainLeave, ISODate, WeekContext } from "@/lib/domain/types";

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export async function getSettings() {
  return prisma.settings.upsert({ where: { id: "global" }, create: { id: "global" }, update: {} });
}

export type AppSettings = Awaited<ReturnType<typeof getSettings>>;

// ---------------------------------------------------------------------------
// Audit log (FR13): who, what, when, why
// ---------------------------------------------------------------------------

type Tx = Prisma.TransactionClient | typeof prisma;

export async function audit(
  entry: { actorId: string | null; action: string; entity: string; entityId: string; change: unknown; reason?: string | null },
  tx: Tx = prisma,
) {
  await tx.auditLog.create({
    data: {
      actorId: entry.actorId,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId,
      change: JSON.parse(JSON.stringify(entry.change ?? {})),
      reason: entry.reason ?? null,
    },
  });
}

// ---------------------------------------------------------------------------
// Notifications (FR12)
// ---------------------------------------------------------------------------

let transport: Transporter | null = null;
function mailer(): Transporter {
  if (transport) return transport;
  transport = process.env.SMTP_HOST
    ? nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT ?? 587),
        secure: Number(process.env.SMTP_PORT) === 465,
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
      })
    : // No SMTP configured: build the message but don't send (logged below).
      nodemailer.createTransport({ jsonTransport: true });
  return transport;
}

export async function sendEmail(to: string[], subject: string, text: string) {
  if (to.length === 0 || process.env.SHIFTSYNC_SILENT_EMAIL === "1") return;
  const appUrl = process.env.APP_URL ?? "http://localhost:3000";
  try {
    await mailer().sendMail({
      from: process.env.MAIL_FROM ?? "ShiftSync <no-reply@shiftsync.local>",
      bcc: to, // one email, recipients hidden from each other
      subject: `[ShiftSync] ${subject}`,
      text: `${text}\n\nOpen ShiftSync: ${appUrl}\n`,
    });
    if (!process.env.SMTP_HOST && process.env.NODE_ENV !== "test") {
      console.info(`[email:not-sent:no-smtp] to=${to.length} recipient(s) subject="${subject}"`);
    }
  } catch (err) {
    // Email must never break the main action; the in-app notification exists.
    console.error("[email] send failed:", err);
  }
}

/** Create in-app notifications and send one email to the same users. */
export async function notify(userIds: string[], title: string, body: string, link?: string) {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return;
  await prisma.notification.createMany({ data: ids.map((userId) => ({ userId, title, body, link })) });
  const users = await prisma.user.findMany({ where: { id: { in: ids }, active: true }, select: { email: true } });
  await sendEmail(users.map((u) => u.email), title, body);
}

export async function adminIds(): Promise<string[]> {
  const admins = await prisma.user.findMany({ where: { role: "ADMIN", active: true }, select: { id: true } });
  return admins.map((a) => a.id);
}

// ---------------------------------------------------------------------------
// Roster week → rule-engine context
// ---------------------------------------------------------------------------

export async function loadTeamsAndTemplates() {
  const [teams, templates] = await Promise.all([
    prisma.team.findMany({ orderBy: { name: "asc" } }),
    prisma.shiftTemplate.findMany({ orderBy: { startTimeIST: "asc" } }),
  ]);
  return { teams, templates };
}

/** Active agents (role USER with a team). */
export async function loadAgents() {
  return prisma.user.findMany({
    where: { role: "USER", active: true, teamId: { not: null } },
    orderBy: { name: "asc" },
    include: { team: true },
  });
}

export async function approvedLeavesBetween(start: ISODate, end: ISODate): Promise<DomainLeave[]> {
  const leaves = await prisma.leaveRequest.findMany({
    where: { status: "APPROVED", startDate: { lte: isoToDbDate(end) }, endDate: { gte: isoToDbDate(start) } },
  });
  return leaves.map((l) => ({
    userId: l.userId,
    startDate: dbDateToISO(l.startDate),
    endDate: dbDateToISO(l.endDate),
    type: l.type,
  }));
}

/** Build the rule-engine context for a week (assignments from the DB). */
export async function loadWeekContext(weekStart: ISODate): Promise<WeekContext & { weekId: string | null }> {
  const [week, agents, { teams, templates }, settings, approvedLeaves] = await Promise.all([
    prisma.week.findUnique({ where: { weekStart: isoToDbDate(weekStart) }, include: { assignments: true } }),
    loadAgents(),
    loadTeamsAndTemplates(),
    getSettings(),
    approvedLeavesBetween(weekStart, addDays(weekStart, 6)),
  ]);
  return {
    weekId: week?.id ?? null,
    weekStart,
    agents: agents.map((a) => ({ id: a.id, name: a.name, teamId: a.teamId!, contractMinHours: a.contractMinHours })),
    teams: teams.map((t) => ({ id: t.id, name: t.name, displayName: t.displayName, allowedPatterns: t.allowedPatterns, allowNight: t.allowNight })),
    // All templates (incl. inactive) so existing assignments still resolve.
    templates: templates.map((t) => ({
      id: t.id, name: t.name, pattern: t.pattern, startTimeIST: t.startTimeIST, endTimeIST: t.endTimeIST, breakMinutes: t.breakMinutes, isNight: t.isNight,
    })),
    assignments: (week?.assignments ?? []).map((a) => ({ userId: a.userId, date: dbDateToISO(a.date), templateId: a.templateId })),
    approvedLeaves,
    settings: {
      minCoverageWeekday: settings.minCoverageWeekday,
      minCoverageWeekend: settings.minCoverageWeekend,
      leaveHoursPolicy: settings.leaveHoursPolicy,
    },
  };
}

/** Result type returned by every mutation (Server Actions show it in the UI). */
export type ActionResult = {
  ok: boolean;
  message: string;
  violations?: { severity: "error" | "warning"; message: string }[];
};

export const ok = (message: string, violations?: ActionResult["violations"]): ActionResult => ({ ok: true, message, violations });
export const fail = (message: string, violations?: ActionResult["violations"]): ActionResult => ({ ok: false, message, violations });
