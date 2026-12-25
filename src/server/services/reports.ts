/**
 * Reports (FR11) and admin dashboard data (FR10).
 */
import * as XLSX from "xlsx";
import { prisma } from "../db";
import { buildMonthlyReport, type MonthlyRow } from "@/lib/reports/monthly";
import { weeklyHours } from "@/lib/rules/engine";
import { dbDateToISO, formatDateTime, formatTime, IST, isoToDbDate, isWeekendDate, monthRange, templatePaidMinutes, todayIST, weekStartOf } from "@/lib/domain/time";
import type { ISODate } from "@/lib/domain/types";
import { approvedLeavesBetween, loadAgents, loadWeekContext } from "./core";

async function monthData(month: string) {
  const range = monthRange(month);
  const [agents, shifts, leaves] = await Promise.all([
    loadAgents(),
    prisma.assignment.findMany({
      where: { date: { gte: isoToDbDate(range.start), lte: isoToDbDate(range.end) }, week: { status: "PUBLISHED" } },
      include: { template: true, attendance: true, user: { include: { team: true } } },
      orderBy: [{ date: "asc" }, { user: { name: "asc" } }],
    }),
    approvedLeavesBetween(range.start, range.end),
  ]);
  return { range, agents, shifts, leaves };
}

export async function monthlyReport(month: string): Promise<MonthlyRow[]> {
  const { range, agents, shifts, leaves } = await monthData(month);
  return buildMonthlyReport(
    agents.map((a) => ({ id: a.id, name: a.name, email: a.email, team: a.team!.displayName })),
    shifts.map((s) => ({
      userId: s.userId,
      date: dbDateToISO(s.date),
      paidMinutes: templatePaidMinutes(s.template),
      isWeekend: s.isWeekend,
      status: s.attendance?.status ?? null,
      workedMinutes: s.attendance?.workedMinutes ?? 0,
      lateMinutes: s.attendance?.lateMinutes ?? 0,
    })),
    leaves,
    range,
  );
}

/** Excel workbook for payroll: Summary, Shifts (detail) and Leave sheets. */
export async function monthlyWorkbook(month: string): Promise<Buffer> {
  const rows = await monthlyReport(month);
  const { shifts, leaves, agents } = await monthData(month);
  const names = new Map(agents.map((a) => [a.id, a.name]));

  const wb = XLSX.utils.book_new();
  const summary = XLSX.utils.json_to_sheet(
    rows.map((r) => ({
      Agent: r.name, Email: r.email, Team: r.team, Shifts: r.shifts, "Scheduled hours": r.scheduledHours,
      "Worked hours (Zoom)": r.workedHours, "Days present": r.presentDays, Lates: r.lates, "Late minutes": r.lateMinutes,
      "Early leaves": r.earlyLeaves, Absences: r.absences, "Leave days": r.leaveDays, "Weekends worked": r.weekendsWorked,
    })),
  );
  summary["!cols"] = [{ wch: 24 }, { wch: 30 }, { wch: 12 }, ...Array(10).fill({ wch: 14 })];
  XLSX.utils.book_append_sheet(wb, summary, "Summary");

  const detail = XLSX.utils.json_to_sheet(
    shifts.map((s) => ({
      Date: dbDateToISO(s.date), Agent: s.user.name, Team: s.user.team?.displayName ?? "", Shift: s.template.name,
      "Start (IST)": formatTime(s.startUtc, IST), "End (IST)": formatTime(s.endUtc, IST), Weekend: s.isWeekend ? "Yes" : "No",
      Status: s.attendance?.status ?? "NO DATA",
      "First activity (IST)": s.attendance?.firstActivity ? formatDateTime(s.attendance.firstActivity) : "",
      "Last activity (IST)": s.attendance?.lastActivity ? formatDateTime(s.attendance.lastActivity) : "",
      "Worked hours": Math.round(((s.attendance?.workedMinutes ?? 0) / 60) * 10) / 10,
      Source: s.attendance?.source ?? "", "Corrected by admin": s.attendance?.manualOverride ? "Yes" : "No",
    })),
  );
  detail["!cols"] = [{ wch: 12 }, { wch: 24 }, { wch: 12 }, { wch: 16 }, ...Array(9).fill({ wch: 16 })];
  XLSX.utils.book_append_sheet(wb, detail, "Shifts");

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(leaves.map((l) => ({ Agent: names.get(l.userId) ?? l.userId, Type: l.type, From: l.startDate, To: l.endDate }))),
    "Leave",
  );
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

export async function dashboardData(date: ISODate = todayIST()) {
  const weekStart = weekStartOf(date);
  const week = await prisma.week.findUnique({ where: { weekStart: isoToDbDate(weekStart) } });
  const [today, leavesToday, ctx, rotation, worked, lastSync] = await Promise.all([
    prisma.assignment.findMany({
      where: { date: isoToDbDate(date), week: { status: "PUBLISHED" } },
      include: { attendance: true, template: true, user: { include: { team: true } } },
      orderBy: { startUtc: "asc" },
    }),
    approvedLeavesBetween(date, date),
    loadWeekContext(weekStart),
    prisma.weekendRotation.findMany({ include: { user: true, team: true }, orderBy: [{ team: { name: "asc" } }, { weekendsWorkedCount: "desc" }] }),
    prisma.attendanceLog.groupBy({
      by: ["assignmentId"],
      where: { assignment: { weekId: week?.id ?? "-" } },
      _sum: { workedMinutes: true },
    }),
    prisma.auditLog.findFirst({ where: { action: "ATTENDANCE_SYNC" }, orderBy: { timestamp: "desc" } }),
  ]);

  // Worked minutes per user this week (from Zoom activity).
  const weekAssignments = ctx.weekId ? await prisma.assignment.findMany({ where: { weekId: ctx.weekId }, select: { id: true, userId: true } }) : [];
  const ownerOf = new Map(weekAssignments.map((a) => [a.id, a.userId]));
  const workedByUser = new Map<string, number>();
  for (const w of worked) {
    const u = ownerOf.get(w.assignmentId);
    if (u) workedByUser.set(u, (workedByUser.get(u) ?? 0) + (w._sum.workedMinutes ?? 0));
  }

  const teams = ctx.teams.map((t) => {
    const shifts = today.filter((a) => a.user.teamId === t.id);
    const count = (s: string) => shifts.filter((a) => (a.attendance?.status ?? "PENDING") === s).length;
    const onLeave = leavesToday.filter((l) => ctx.agents.find((a) => a.id === l.userId)?.teamId === t.id).length;
    return {
      id: t.id, name: t.displayName, scheduled: shifts.length,
      present: count("PRESENT"), late: count("LATE"), earlyLeave: count("EARLY_LEAVE"), absent: count("ABSENT"),
      pending: count("PENDING"), onLeave,
    };
  });

  const coverage = [...new Set(today.map((a) => a.templateId))].map((id) => {
    const list = today.filter((a) => a.templateId === id);
    const t = list[0].template;
    const here = list.filter((a) => ["PRESENT", "LATE", "EARLY_LEAVE"].includes(a.attendance?.status ?? "")).length;
    return { id, name: t.name, time: `${t.startTimeIST}–${t.endTimeIST} IST`, scheduled: list.length, present: here, min: isWeekendDate(date) ? ctx.settings.minCoverageWeekend : ctx.settings.minCoverageWeekday };
  });

  const hours = ctx.agents.map((a) => {
    const h = weeklyHours(ctx, a.id);
    return {
      id: a.id, name: a.name, team: ctx.teams.find((t) => t.id === a.teamId)?.displayName ?? "",
      scheduledHours: h.scheduledMinutes / 60, leaveCreditHours: h.leaveCreditMinutes / 60, requiredHours: h.requiredMinutes / 60,
      totalHours: h.totalMinutes / 60, workedHours: Math.round(((workedByUser.get(a.id) ?? 0) / 60) * 10) / 10, below: !h.meetsMinimum,
    };
  }).sort((x, y) => Number(y.below) - Number(x.below) || x.team.localeCompare(y.team) || x.name.localeCompare(y.name));

  return { date, weekStart, weekPublished: week?.status === "PUBLISHED", today, teams, coverage, hours, rotation, leavesToday, lastSync };
}
