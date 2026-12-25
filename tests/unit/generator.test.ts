/**
 * Roster generator tests: team constraints, fixed weekly timing, weekday
 * coverage, preference priority rules, weekend rotation fairness, leave.
 */
import { generateRoster, orderByPriority, type GeneratorAgent, type GeneratorInput } from "../../src/lib/roster/generator";
import { hasErrors } from "../../src/lib/rules/engine";
import { addDays, isWeekendDate } from "../../src/lib/domain/time";
import { DATES, es, morning, night, SAT, templates, ticketing, uk, vouchers, WEEK, WED } from "./fixtures";

function agents(prefix: string, teamId: string, n: number): GeneratorAgent[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `${prefix}${i + 1}`,
    name: `${prefix.toUpperCase()} Agent ${String(i + 1).padStart(2, "0")}`,
    teamId,
    contractMinHours: 40,
    joinDate: `20${String(15 + i).padStart(2, "0")}-01-01`, // agent 1 is most senior
    recentWeekendCount: 0,
    lastWeekendDate: null,
  }));
}

function input(partial: Partial<GeneratorInput> = {}): GeneratorInput {
  return {
    weekStart: WEEK,
    agents: [...agents("v", vouchers.id, 10), ...agents("t", ticketing.id, 20)],
    teams: [vouchers, ticketing],
    templates,
    preferences: [],
    approvedLeaves: [],
    settings: { minCoverageWeekday: 3, minCoverageWeekend: 2, leaveHoursPolicy: "COUNT", priorityRule: "SENIORITY" },
    ...partial,
  };
}

describe("generateRoster — client constraints", () => {
  const out = generateRoster(input());
  const timingOf = new Map(out.weeklyTimings.map((t) => [t.userId, t.templateId]));

  it("produces a publishable roster with no rule errors", () => {
    expect(hasErrors(out.violations)).toBe(false);
    expect(out.violations).toEqual([]);
  });
  it("puts every Vouchers agent on Morning", () => {
    for (let i = 1; i <= 10; i++) expect(timingOf.get(`v${i}`)).toBe(morning.id);
  });
  it("never schedules Ticketing on night or Morning", () => {
    const ticketingIds = new Set(Array.from({ length: 20 }, (_, i) => `t${i + 1}`));
    const used = out.assignments.filter((a) => ticketingIds.has(a.userId)).map((a) => a.templateId);
    expect(used).not.toContain(night.id);
    expect(used).not.toContain(morning.id);
  });
  it("splits Ticketing evenly between UK+IST and Spanish+IST", () => {
    const values = [...timingOf.values()];
    expect(values.filter((v) => v === uk.id)).toHaveLength(10);
    expect(values.filter((v) => v === es.id)).toHaveLength(10);
  });
  it("keeps one timing per agent for the whole week", () => {
    for (const a of out.assignments) expect(a.templateId).toBe(timingOf.get(a.userId));
  });
  it("schedules every agent on every weekday", () => {
    for (let i = 1; i <= 30; i++) {
      const id = i <= 10 ? `v${i}` : `t${i - 10}`;
      const days = out.assignments.filter((a) => a.userId === id && !isWeekendDate(a.date)).map((a) => a.date);
      expect(days).toEqual(DATES.slice(0, 5));
    }
  });
  it("assigns weekend duty (Sat + Sun) to minCoverageWeekend agents per timing", () => {
    // Vouchers: 1 timing × 2, Ticketing: 2 timings × 2
    expect(out.weekendUserIds).toHaveLength(6);
    for (const id of out.weekendUserIds) {
      const w = out.assignments.filter((a) => a.userId === id && a.isWeekend);
      expect(w).toHaveLength(2);
    }
  });
  it("is deterministic", () => {
    expect(generateRoster(input())).toEqual(out);
  });
});

describe("preferences and priority rules", () => {
  const three = agents("t", ticketing.id, 4); // capacity 2 per timing
  const prefs = three.map((a, i) => ({ userId: a.id, pattern: "UK_IST" as const, createdAt: new Date(2027, 0, 1, 10, 10 - i) }));

  it("SENIORITY: the most senior agents get their preference", () => {
    const out = generateRoster(input({ agents: three, preferences: prefs }));
    const uks = out.weeklyTimings.filter((t) => t.templateId === uk.id).map((t) => t.userId).sort();
    expect(uks).toEqual(["t1", "t2"]);
    expect(out.notes.filter((n) => n.includes("couldn't be honoured"))).toHaveLength(2);
  });
  it("FIRST_COME: the earliest requests win", () => {
    const out = generateRoster(input({ agents: three, preferences: prefs, settings: { ...input().settings, priorityRule: "FIRST_COME" } }));
    const uks = out.weeklyTimings.filter((t) => t.templateId === uk.id).map((t) => t.userId).sort();
    expect(uks).toEqual(["t3", "t4"]); // created later minutes = earlier for higher index
  });
  it("ROTATION: agents denied last week go first", () => {
    const rotated = three.map((a) => ({ ...a, lastPreferenceHonoured: a.id === "t1" || a.id === "t2" }));
    const order = orderByPriority(rotated, new Map(prefs.map((p) => [p.userId, p])), "ROTATION").map((a) => a.id);
    expect(order.slice(0, 2).sort()).toEqual(["t3", "t4"]);
  });
  it("ignores preferences outside the team's allowed patterns", () => {
    const v = agents("v", vouchers.id, 3);
    const out = generateRoster(input({ agents: v, preferences: [{ userId: "v1", pattern: "UK_IST", createdAt: new Date() }] }));
    expect(out.weeklyTimings.every((t) => t.templateId === morning.id)).toBe(true);
  });
  it("keeps last week's timing for agents without a preference", () => {
    const list = agents("t", ticketing.id, 4).map((a) => ({ ...a, previousTemplateId: es.id }));
    list[0].previousTemplateId = uk.id;
    const out = generateRoster(input({ agents: list }));
    expect(out.weeklyTimings.find((t) => t.userId === "t1")?.templateId).toBe(uk.id);
  });
});

describe("weekend rotation fairness", () => {
  it("picks agents with the fewest recent weekends, then longest since last", () => {
    const list = agents("v", vouchers.id, 4);
    list[0].recentWeekendCount = 2;
    list[1].recentWeekendCount = 1;
    list[2].recentWeekendCount = 1;
    list[2].lastWeekendDate = "2026-12-01";
    list[1].lastWeekendDate = "2026-12-20";
    list[3].recentWeekendCount = 0;
    const out = generateRoster(input({ agents: list }));
    expect(out.weekendUserIds.sort()).toEqual(["v3", "v4"]);
  });

  it("distributes weekends evenly over many weeks", () => {
    const team = agents("v", vouchers.id, 10);
    const counts = new Map(team.map((a) => [a.id, 0]));
    let week = WEEK;
    for (let w = 0; w < 10; w++) {
      const out = generateRoster(
        input({ weekStart: week, agents: team.map((a) => ({ ...a, recentWeekendCount: counts.get(a.id)! })) }),
      );
      for (const id of out.weekendUserIds) counts.set(id, counts.get(id)! + 1);
      week = addDays(week, 7);
    }
    // 10 weeks × 2 per weekend / 10 agents = exactly 2 each
    expect([...counts.values()]).toEqual(Array(10).fill(2));
  });
});

describe("approved leave", () => {
  it("does not schedule leave days and stays at 40h via leave credit", () => {
    const out = generateRoster(input({ approvedLeaves: [{ userId: "t5", startDate: WED, endDate: WED, type: "CASUAL" }] }));
    expect(out.assignments.find((a) => a.userId === "t5" && a.date === WED)).toBeUndefined();
    expect(out.violations.filter((v) => v.userId === "t5")).toEqual([]);
  });
  it("does not pick an agent on weekend leave for weekend duty", () => {
    const team = agents("v", vouchers.id, 4);
    const out = generateRoster(input({ agents: team, approvedLeaves: [{ userId: "v4", startDate: SAT, endDate: SAT, type: "CASUAL" }] }));
    expect(out.weekendUserIds).not.toContain("v4");
  });
});
