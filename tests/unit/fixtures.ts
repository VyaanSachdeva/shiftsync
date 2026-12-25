/** Shared test fixtures mirroring the client's real setup. */
import type { DomainAgent, DomainTeam, DomainTemplate, WeekContext } from "../../src/lib/domain/types";
import { weekDates, isWeekendDate } from "../../src/lib/domain/time";

export const WEEK = "2027-01-04"; // a Monday
export const DATES = weekDates(WEEK);
export const [MON, TUE, WED, THU, FRI, SAT, SUN] = DATES;

export const vouchers: DomainTeam = { id: "t-v", name: "VOUCHERS", displayName: "Vouchers", allowedPatterns: ["MORNING"], allowNight: false };
export const ticketing: DomainTeam = { id: "t-t", name: "TICKETING", displayName: "Ticketing", allowedPatterns: ["UK_IST", "SPANISH_IST"], allowNight: false };
export const teams = [vouchers, ticketing];

export const morning: DomainTemplate = { id: "tpl-m", name: "Morning", pattern: "MORNING", startTimeIST: "07:00", endTimeIST: "16:00", breakMinutes: 60, isNight: false };
export const uk: DomainTemplate = { id: "tpl-uk", name: "UK + IST", pattern: "UK_IST", startTimeIST: "12:30", endTimeIST: "21:30", breakMinutes: 60, isNight: false };
export const es: DomainTemplate = { id: "tpl-es", name: "Spanish + IST", pattern: "SPANISH_IST", startTimeIST: "11:30", endTimeIST: "20:30", breakMinutes: 60, isNight: false };
export const night: DomainTemplate = { id: "tpl-n", name: "UK Night", pattern: "UK_IST", startTimeIST: "22:00", endTimeIST: "07:00", breakMinutes: 60, isNight: true };
export const templates = [morning, uk, es, night];

export const agent = (id: string, teamId: string, name = id): DomainAgent => ({ id, name, teamId, contractMinHours: 40 });

/** Assign every weekday (and optionally the weekend) on one template. */
export function fullWeek(userId: string, templateId: string, weekend = false) {
  return DATES.filter((d) => weekend || !isWeekendDate(d)).map((date) => ({ userId, date, templateId }));
}

export function ctx(partial: Partial<WeekContext>): WeekContext {
  return {
    weekStart: WEEK,
    agents: [],
    teams,
    templates,
    assignments: [],
    approvedLeaves: [],
    // Coverage off by default so each test isolates one rule.
    settings: { minCoverageWeekday: 0, minCoverageWeekend: 0, leaveHoursPolicy: "COUNT" },
    ...partial,
  };
}
