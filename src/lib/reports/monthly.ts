/**
 * Monthly payroll report aggregation — pure.
 */
import { datesBetween, isWeekendDate, weekStartOf } from "../domain/time";
import type { AttendanceStatus, ISODate } from "../domain/types";

export interface ReportShift {
  userId: string;
  date: ISODate;
  paidMinutes: number;
  isWeekend: boolean;
  status: AttendanceStatus | null; // null = no attendance record yet
  workedMinutes: number;
  lateMinutes: number;
}

export interface ReportAgent {
  id: string;
  name: string;
  email: string;
  team: string;
}

export interface ReportLeave {
  userId: string;
  startDate: ISODate;
  endDate: ISODate;
  type: string;
}

export interface MonthlyRow {
  name: string;
  email: string;
  team: string;
  shifts: number;
  scheduledHours: number;
  workedHours: number;
  presentDays: number;
  lates: number;
  lateMinutes: number;
  earlyLeaves: number;
  absences: number;
  leaveDays: number;
  weekendsWorked: number;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function buildMonthlyReport(
  agents: ReportAgent[],
  shifts: ReportShift[],
  leaves: ReportLeave[],
  month: { start: ISODate; end: ISODate },
): MonthlyRow[] {
  return agents
    .map((agent) => {
      const mine = shifts.filter((s) => s.userId === agent.id && s.date >= month.start && s.date <= month.end);
      const weekends = new Set(mine.filter((s) => s.isWeekend).map((s) => weekStartOf(s.date)));
      const leaveDays = new Set<string>();
      for (const l of leaves.filter((x) => x.userId === agent.id)) {
        for (const d of datesBetween(l.startDate, l.endDate)) {
          if (d >= month.start && d <= month.end && !isWeekendDate(d)) leaveDays.add(d);
        }
      }
      const count = (s: AttendanceStatus) => mine.filter((x) => x.status === s).length;
      return {
        name: agent.name,
        email: agent.email,
        team: agent.team,
        shifts: mine.length,
        scheduledHours: round1(mine.reduce((a, s) => a + s.paidMinutes, 0) / 60),
        workedHours: round1(mine.reduce((a, s) => a + s.workedMinutes, 0) / 60),
        presentDays: count("PRESENT") + count("LATE") + count("EARLY_LEAVE"),
        lates: count("LATE"),
        lateMinutes: mine.reduce((a, s) => a + s.lateMinutes, 0),
        earlyLeaves: count("EARLY_LEAVE"),
        absences: count("ABSENT"),
        leaveDays: leaveDays.size,
        weekendsWorked: weekends.size,
      };
    })
    .sort((a, b) => a.team.localeCompare(b.team) || a.name.localeCompare(b.name));
}
