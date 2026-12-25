/**
 * Weekly roster generator — pure, deterministic, no I/O.
 *
 * Steps
 *  1. Weekly timing per agent (ONE template for the whole week):
 *       - teams with a single eligible template (Vouchers → Morning) get it;
 *       - otherwise (Ticketing → UK+IST / Spanish+IST) agents are split evenly
 *         across eligible templates, honouring preferences in the order given
 *         by the configured priority rule (seniority | rotation | first-come).
 *  2. Weekday coverage: every agent works Mon–Fri except approved-leave days.
 *  3. Weekend duty by fair rotation: per team and per timing, pick the
 *     agents with the fewest recent weekends (tie → longest since last
 *     weekend → most junior → name). Selected agents work Sat + Sun.
 *  4. Validate the result with the shared rule engine (40h minimum etc.).
 *
 * The admin reviews the draft (and can edit it) before publishing.
 */
import { eligibleTemplates, leaveDatesFor, validateWeek, type Violation } from "../rules/engine";
import { isWeekendDate, weekDates } from "../domain/time";
import {
  PATTERN_LABEL,
  type DomainAgent,
  type DomainAssignment,
  type DomainLeave,
  type DomainTeam,
  type DomainTemplate,
  type ISODate,
  type PriorityRule,
  type RuleSettings,
  type ShiftPattern,
} from "../domain/types";

export interface GeneratorAgent extends DomainAgent {
  joinDate: ISODate;
  /** Template the agent worked last week (keeps timings stable). */
  previousTemplateId?: string | null;
  /** Weekends worked within the fairness look-back window. */
  recentWeekendCount: number;
  lastWeekendDate?: ISODate | null;
  /** For the ROTATION priority rule: was last week's preference honoured? */
  lastPreferenceHonoured?: boolean | null;
}

export interface GeneratorPreference {
  userId: string;
  pattern: ShiftPattern;
  createdAt: Date;
}

export interface GeneratorInput {
  weekStart: ISODate;
  agents: GeneratorAgent[];
  teams: DomainTeam[];
  templates: DomainTemplate[];
  preferences: GeneratorPreference[];
  approvedLeaves: DomainLeave[];
  settings: RuleSettings & { priorityRule: PriorityRule };
}

export interface GeneratedAssignment extends DomainAssignment {
  isWeekend: boolean;
}

export interface GeneratorOutput {
  weeklyTimings: { userId: string; templateId: string }[];
  assignments: GeneratedAssignment[];
  weekendUserIds: string[];
  notes: string[];
  violations: Violation[];
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/** Order agents for preference allocation according to the priority rule. */
export function orderByPriority(
  agents: GeneratorAgent[],
  prefs: Map<string, GeneratorPreference>,
  rule: PriorityRule,
): GeneratorAgent[] {
  const list = [...agents];
  const seniority = (a: GeneratorAgent, b: GeneratorAgent) =>
    a.joinDate < b.joinDate ? -1 : a.joinDate > b.joinDate ? 1 : byName(a, b);

  if (rule === "SENIORITY") return list.sort(seniority);

  if (rule === "FIRST_COME") {
    return list.sort((a, b) => {
      const pa = prefs.get(a.id)?.createdAt.getTime() ?? Infinity;
      const pb = prefs.get(b.id)?.createdAt.getTime() ?? Infinity;
      return pa !== pb ? pa - pb : byName(a, b);
    });
  }

  // ROTATION: agents whose preference was NOT honoured last week go first,
  // then agents who had no preference last week, then those who were
  // honoured. Ties: junior first (so seniors don't always win), then name.
  const rank = (a: GeneratorAgent) =>
    a.lastPreferenceHonoured === false ? 0 : a.lastPreferenceHonoured == null ? 1 : 2;
  return list.sort((a, b) => {
    const r = rank(a) - rank(b);
    if (r !== 0) return r;
    return a.joinDate > b.joinDate ? -1 : a.joinDate < b.joinDate ? 1 : byName(a, b);
  });
}

/**
 * Allocate one weekly timing per agent across a team's eligible templates.
 * Capacity per template = ceil(n / k) so the team is split evenly and each
 * timing keeps enough people for coverage. [ASSUMPTION: even split]
 */
export function allocateTimings(
  agents: GeneratorAgent[],
  templates: DomainTemplate[],
  prefs: Map<string, GeneratorPreference>,
  rule: PriorityRule,
  notes: string[],
): Map<string, string> {
  const result = new Map<string, string>();
  if (templates.length === 0 || agents.length === 0) return result;
  if (templates.length === 1) {
    for (const a of agents) result.set(a.id, templates[0].id);
    return result;
  }

  const capacity = Math.ceil(agents.length / templates.length);
  const used = new Map(templates.map((t) => [t.id, 0]));
  const templateForPattern = (p: ShiftPattern) => templates.find((t) => t.pattern === p);
  const hasRoom = (id: string) => (used.get(id) ?? 0) < capacity;
  const take = (agentId: string, templateId: string) => {
    result.set(agentId, templateId);
    used.set(templateId, (used.get(templateId) ?? 0) + 1);
  };

  // Pass 1 — honour preferences in priority order.
  for (const agent of orderByPriority(agents, prefs, rule)) {
    const pref = prefs.get(agent.id);
    if (!pref) continue;
    const t = templateForPattern(pref.pattern);
    if (!t) {
      notes.push(`${agent.name}'s preference (${PATTERN_LABEL[pref.pattern]}) isn't available for their team.`);
    } else if (hasRoom(t.id)) {
      take(agent.id, t.id);
    } else {
      notes.push(`${agent.name}'s preference for ${PATTERN_LABEL[pref.pattern]} couldn't be honoured — ${t.name} is full.`);
    }
  }

  // Pass 2 — everyone else: keep last week's timing if possible, otherwise
  // the template with the most free places.
  for (const agent of [...agents].sort(byName)) {
    if (result.has(agent.id)) continue;
    const prev = agent.previousTemplateId;
    if (prev && used.has(prev) && hasRoom(prev)) {
      take(agent.id, prev);
      continue;
    }
    const best = [...templates].sort((x, y) => (used.get(x.id) ?? 0) - (used.get(y.id) ?? 0))[0];
    take(agent.id, best.id);
  }
  return result;
}

/** Fairness order for weekend duty (fewest recent weekends first). */
export function weekendOrder(agents: GeneratorAgent[]): GeneratorAgent[] {
  return [...agents].sort((a, b) => {
    if (a.recentWeekendCount !== b.recentWeekendCount) return a.recentWeekendCount - b.recentWeekendCount;
    const la = a.lastWeekendDate ?? "";
    const lb = b.lastWeekendDate ?? "";
    if (la !== lb) return la < lb ? -1 : 1; // never / longest ago first
    if (a.joinDate !== b.joinDate) return a.joinDate > b.joinDate ? -1 : 1; // junior first
    return byName(a, b);
  });
}

export function generateRoster(input: GeneratorInput): GeneratorOutput {
  const notes: string[] = [];
  const dates = weekDates(input.weekStart);
  const saturday = dates[5];
  const sunday = dates[6];
  const prefs = new Map(input.preferences.map((p) => [p.userId, p]));
  const timings = new Map<string, string>();
  const weekendUserIds: string[] = [];

  for (const team of input.teams) {
    const members = input.agents.filter((a) => a.teamId === team.id);
    if (members.length === 0) continue;
    const eligible = eligibleTemplates(team, input.templates);
    if (eligible.length === 0) {
      notes.push(`No shift template is allowed for ${team.displayName}; its agents were not scheduled.`);
      continue;
    }

    // 1. weekly timings
    for (const [userId, templateId] of allocateTimings(members, eligible, prefs, input.settings.priorityRule, notes)) {
      timings.set(userId, templateId);
    }

    // 3. weekend rotation, per timing so every weekend shift is covered
    for (const t of eligible) {
      const pool = members.filter((m) => {
        if (timings.get(m.id) !== t.id) return false;
        const leave = leaveDatesFor(m.id, input.approvedLeaves);
        return !leave.has(saturday) && !leave.has(sunday);
      });
      if (pool.length === 0 && members.some((m) => timings.get(m.id) === t.id)) {
        notes.push(`Nobody on ${t.name} (${team.displayName}) is available this weekend.`);
        continue;
      }
      const picks = weekendOrder(pool).slice(0, input.settings.minCoverageWeekend);
      if (picks.length > 0 && picks.length < input.settings.minCoverageWeekend) {
        notes.push(`Only ${picks.length} ${team.displayName} agent(s) on ${t.name} are available this weekend.`);
      }
      weekendUserIds.push(...picks.map((p) => p.id));
    }
  }

  // 2. assignments
  const weekendSet = new Set(weekendUserIds);
  const assignments: GeneratedAssignment[] = [];
  for (const agent of input.agents) {
    const templateId = timings.get(agent.id);
    if (!templateId) continue;
    const leave = leaveDatesFor(agent.id, input.approvedLeaves);
    for (const date of dates) {
      if (leave.has(date)) continue;
      const weekend = isWeekendDate(date);
      if (weekend && !weekendSet.has(agent.id)) continue;
      assignments.push({ userId: agent.id, date, templateId, isWeekend: weekend });
    }
  }

  // 4. validate with the shared rule engine
  const violations = validateWeek({
    weekStart: input.weekStart,
    agents: input.agents,
    teams: input.teams,
    templates: input.templates,
    assignments,
    approvedLeaves: input.approvedLeaves,
    settings: input.settings,
  });

  return {
    weeklyTimings: [...timings].map(([userId, templateId]) => ({ userId, templateId })),
    assignments,
    weekendUserIds,
    notes,
    violations,
  };
}
