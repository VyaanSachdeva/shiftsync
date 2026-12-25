/**
 * Domain types shared by the pure business-logic modules (rule engine,
 * roster generator, attendance calculator).
 *
 * These deliberately mirror — but do not import — the Prisma enums, so the
 * pure modules (and their Jest tests) never depend on the database client.
 */

/** A calendar date in IST, formatted "YYYY-MM-DD". */
export type ISODate = string;

export type Role = "USER" | "ADMIN";
export type TeamName = "VOUCHERS" | "TICKETING";
export type ShiftPattern = "MORNING" | "UK_IST" | "SPANISH_IST";
export type LeaveType = "CASUAL" | "SICK" | "EARNED" | "UNPAID";
export type PriorityRule = "SENIORITY" | "ROTATION" | "FIRST_COME";
export type LeaveHoursPolicy = "COUNT" | "EXCUSE";
export type AttendanceStatus =
  | "PENDING"
  | "PRESENT"
  | "LATE"
  | "EARLY_LEAVE"
  | "ABSENT"
  | "ON_LEAVE";

export const PATTERN_LABEL: Record<ShiftPattern, string> = {
  MORNING: "Morning",
  UK_IST: "UK + IST",
  SPANISH_IST: "Spanish + IST",
};

export const TEAM_LABEL: Record<TeamName, string> = {
  VOUCHERS: "Vouchers",
  TICKETING: "Ticketing",
};

export interface DomainTeam {
  id: string;
  name: TeamName;
  displayName: string;
  allowedPatterns: ShiftPattern[];
  allowNight: boolean;
}

export interface DomainTemplate {
  id: string;
  name: string;
  pattern: ShiftPattern;
  startTimeIST: string; // "HH:mm"
  endTimeIST: string; // "HH:mm" (earlier than start => ends next day)
  breakMinutes: number;
  isNight: boolean;
}

export interface DomainAgent {
  id: string;
  name: string;
  teamId: string;
  contractMinHours: number;
}

export interface DomainAssignment {
  userId: string;
  date: ISODate;
  templateId: string;
}

export interface DomainLeave {
  userId: string;
  startDate: ISODate;
  endDate: ISODate;
  type: LeaveType;
}

export interface RuleSettings {
  minCoverageWeekday: number;
  minCoverageWeekend: number;
  leaveHoursPolicy: LeaveHoursPolicy;
}

/** Everything the rule engine needs to judge one roster week. */
export interface WeekContext {
  weekStart: ISODate; // Monday
  agents: DomainAgent[];
  teams: DomainTeam[];
  templates: DomainTemplate[];
  assignments: DomainAssignment[];
  approvedLeaves: DomainLeave[];
  settings: RuleSettings;
}
