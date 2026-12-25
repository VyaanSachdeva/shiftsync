/**
 * Read-side queries shared by several pages.
 */
import { prisma } from "./db";
import { addDays, dbDateToISO, isoToDbDate, todayIST, weekStartOf } from "@/lib/domain/time";
import type { ISODate } from "@/lib/domain/types";

/** Parse ?week=YYYY-MM-DD (any day) into the Monday of that week; default = this week. */
export function weekParam(value: string | string[] | undefined, fallback: ISODate = weekStartOf(todayIST())): ISODate {
  const v = Array.isArray(value) ? value[0] : value;
  if (v && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
    try {
      return weekStartOf(v);
    } catch {
      /* fall through */
    }
  }
  return fallback;
}

export const str = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/**
 * Everything needed to draw a roster grid for one week.
 * Agents only see PUBLISHED weeks (`includeDraft` is for admins).
 */
export async function weekRoster(weekStart: ISODate, includeDraft: boolean) {
  const week = await prisma.week.findUnique({ where: { weekStart: isoToDbDate(weekStart) } });
  const visible = week && (includeDraft || week.status === "PUBLISHED");
  const [agents, teams, templates, assignments, leaves] = await Promise.all([
    prisma.user.findMany({ where: { role: "USER", active: true, teamId: { not: null } }, include: { team: true }, orderBy: { name: "asc" } }),
    prisma.team.findMany(),
    prisma.shiftTemplate.findMany({ orderBy: { startTimeIST: "asc" } }),
    visible
      ? prisma.assignment.findMany({ where: { weekId: week.id }, include: { template: true, attendance: true } })
      : Promise.resolve([]),
    prisma.leaveRequest.findMany({
      where: { status: "APPROVED", startDate: { lte: isoToDbDate(addDays(weekStart, 6)) }, endDate: { gte: isoToDbDate(weekStart) } },
    }),
  ]);
  return {
    week: visible ? week : null,
    agents,
    teams: teams.sort((a, b) => a.displayName.localeCompare(b.displayName)),
    templates,
    assignments: assignments.map((a) => ({ ...a, dateISO: dbDateToISO(a.date) })),
    leaves: leaves.map((l) => ({ ...l, startISO: dbDateToISO(l.startDate), endISO: dbDateToISO(l.endDate) })),
  };
}

export type WeekRoster = Awaited<ReturnType<typeof weekRoster>>;
