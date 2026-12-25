/**
 * Rule engine tests — one block per client rule (R1–R8) plus change,
 * swap and leave validation.
 */
import {
  checkSameTeam,
  checkTeamShift,
  eligibleTemplates,
  hasErrors,
  validateChanges,
  validateLeave,
  validateSwap,
  validateWeek,
  weeklyHours,
} from "../../src/lib/rules/engine";
import {
  agent, ctx, es, fullWeek, morning, night, SAT, SUN, ticketing, TUE, uk, vouchers, WED, MON, FRI,
} from "./fixtures";

const v1 = agent("v1", vouchers.id, "Aarav (V)");
const t1 = agent("t1", ticketing.id, "Riya (T)");
const t2 = agent("t2", ticketing.id, "Kabir (T)");

const rules = (vs: { rule: string }[]) => vs.map((v) => v.rule);

describe("R1 team / shift compatibility", () => {
  it("allows Vouchers on Morning", () => {
    expect(checkTeamShift(v1, vouchers, morning)).toBeNull();
  });
  it("blocks Vouchers on any non-morning timing", () => {
    const v = checkTeamShift(v1, vouchers, uk, MON);
    expect(v?.rule).toBe("TEAM_SHIFT");
    expect(v?.message).toMatch(/can only work Morning shifts/);
  });
  it("allows Ticketing on UK+IST and Spanish+IST", () => {
    expect(checkTeamShift(t1, ticketing, uk)).toBeNull();
    expect(checkTeamShift(t1, ticketing, es)).toBeNull();
  });
  it("never allows Ticketing on night shifts", () => {
    const v = checkTeamShift(t1, ticketing, night, MON);
    expect(v?.severity).toBe("error");
    expect(v?.message).toMatch(/can't be scheduled on night shifts/);
  });
  it("blocks Ticketing on the Morning (Vouchers) timing", () => {
    expect(checkTeamShift(t1, ticketing, morning)?.rule).toBe("TEAM_SHIFT");
  });
  it("eligibleTemplates filters by pattern and night flag", () => {
    expect(eligibleTemplates(vouchers, [morning, uk, es, night]).map((t) => t.id)).toEqual([morning.id]);
    expect(eligibleTemplates(ticketing, [morning, uk, es, night]).map((t) => t.id)).toEqual([uk.id, es.id]);
  });
  it("is reported by validateWeek for a full roster", () => {
    const vs = validateWeek(ctx({ agents: [v1], assignments: fullWeek("v1", uk.id) }));
    expect(rules(vs)).toContain("TEAM_SHIFT");
  });
});

describe("R2 one fixed timing for the whole week", () => {
  it("passes when every day uses the same template", () => {
    expect(validateWeek(ctx({ agents: [t1], assignments: fullWeek("t1", uk.id) }))).toEqual([]);
  });
  it("fails when the timing changes mid-week", () => {
    const a = fullWeek("t1", uk.id).map((x) => (x.date === WED ? { ...x, templateId: es.id } : x));
    const vs = validateWeek(ctx({ agents: [t1], assignments: a }));
    expect(rules(vs)).toContain("FIXED_TIMING");
    expect(vs.find((v) => v.rule === "FIXED_TIMING")?.message).toMatch(/one shift timing all week/);
  });
});

describe("R3 40-hour weekly minimum", () => {
  it("5 weekdays × 8 paid hours meets 40h exactly", () => {
    const c = ctx({ agents: [t1], assignments: fullWeek("t1", uk.id) });
    expect(weeklyHours(c, "t1")).toMatchObject({ scheduledMinutes: 2400, meetsMinimum: true });
  });
  it("weekend duty adds hours", () => {
    const c = ctx({ agents: [t1], assignments: fullWeek("t1", uk.id, true) });
    expect(weeklyHours(c, "t1").scheduledMinutes).toBe(56 * 60);
  });
  it("flags agents below their contract minimum", () => {
    const c = ctx({ agents: [{ ...t1, contractMinHours: 45 }], assignments: fullWeek("t1", uk.id) });
    const v = validateWeek(c).find((x) => x.rule === "MIN_HOURS");
    expect(v?.message).toMatch(/40h this week — below the 45h contract minimum/);
  });
  it("COUNT policy: a paid leave day credits 8h", () => {
    const c = ctx({
      agents: [t1],
      assignments: fullWeek("t1", uk.id).filter((a) => a.date !== TUE),
      approvedLeaves: [{ userId: "t1", startDate: TUE, endDate: TUE, type: "SICK" }],
    });
    expect(weeklyHours(c, "t1")).toMatchObject({ scheduledMinutes: 1920, leaveCreditMinutes: 480, meetsMinimum: true });
    expect(validateWeek(c)).toEqual([]);
  });
  it("COUNT policy: unpaid leave excuses hours pro rata", () => {
    const c = ctx({
      agents: [t1],
      assignments: fullWeek("t1", uk.id).filter((a) => a.date !== TUE),
      approvedLeaves: [{ userId: "t1", startDate: TUE, endDate: TUE, type: "UNPAID" }],
    });
    expect(weeklyHours(c, "t1")).toMatchObject({ requiredMinutes: 1920, leaveCreditMinutes: 0, meetsMinimum: true });
  });
  it("EXCUSE policy: leave reduces the requirement", () => {
    const c = ctx({
      agents: [t1],
      assignments: fullWeek("t1", uk.id).filter((a) => a.date !== TUE && a.date !== WED),
      approvedLeaves: [{ userId: "t1", startDate: TUE, endDate: WED, type: "CASUAL" }],
      settings: { minCoverageWeekday: 1, minCoverageWeekend: 1, leaveHoursPolicy: "EXCUSE" },
    });
    expect(weeklyHours(c, "t1")).toMatchObject({ requiredMinutes: 1440, meetsMinimum: true });
  });
});

describe("R4 no clash with approved leave", () => {
  it("flags a shift on an approved leave day", () => {
    const c = ctx({
      agents: [t1],
      assignments: fullWeek("t1", uk.id),
      approvedLeaves: [{ userId: "t1", startDate: WED, endDate: WED, type: "CASUAL" }],
    });
    const v = validateWeek(c).find((x) => x.rule === "LEAVE_CLASH");
    expect(v?.date).toBe(WED);
    expect(v?.message).toMatch(/approved leave on Wed 6 Jan/);
  });
});

describe("R5 minimum coverage per shift", () => {
  it("warns (not errors) when a shift is under-staffed", () => {
    const c = ctx({
      agents: [t1],
      assignments: fullWeek("t1", uk.id),
      settings: { minCoverageWeekday: 2, minCoverageWeekend: 0, leaveHoursPolicy: "COUNT" },
    });
    const vs = validateWeek(c);
    const cov = vs.filter((v) => v.rule === "COVERAGE");
    expect(cov).toHaveLength(5);
    expect(cov[0].severity).toBe("warning");
    expect(cov[0].message).toMatch(/Only 1 agent on UK \+ IST/);
    expect(hasErrors(vs)).toBe(false);
  });
  it("checks weekend days against the weekend minimum", () => {
    const c = ctx({
      agents: [t1, t2],
      assignments: [...fullWeek("t1", uk.id), ...fullWeek("t2", uk.id)],
      settings: { minCoverageWeekday: 2, minCoverageWeekend: 1, leaveHoursPolicy: "COUNT" },
    });
    const cov = validateWeek(c).filter((v) => v.rule === "COVERAGE");
    expect(cov.map((v) => v.date)).toEqual([SAT, SUN]);
  });
});

describe("R6 every agent works every weekday", () => {
  it("flags a missing weekday", () => {
    const c = ctx({ agents: [t1], assignments: fullWeek("t1", uk.id).filter((a) => a.date !== FRI) });
    const v = validateWeek(c).find((x) => x.rule === "WEEKDAYS");
    expect(v?.date).toBe(FRI);
  });
  it("does not require weekends", () => {
    expect(rules(validateWeek(ctx({ agents: [t1], assignments: fullWeek("t1", uk.id) })))).not.toContain("WEEKDAYS");
  });
});

describe("R7 swaps only within the same team", () => {
  it("blocks cross-team swaps with a clear message", () => {
    const v = checkSameTeam(t1, v1, [vouchers, ticketing]);
    expect(v?.message).toBe("Swaps are only allowed within the same team: Riya (T) is in Ticketing, Aarav (V) is in Vouchers.");
  });
  it("allows same-team swaps", () => {
    expect(checkSameTeam(t1, t2, [ticketing])).toBeNull();
  });
  it("blocks swapping with yourself", () => {
    expect(checkSameTeam(t1, t1, [ticketing])?.rule).toBe("SAME_TEAM_SWAP");
  });
});

describe("R8 one shift per day", () => {
  it("flags double booking", () => {
    const c = ctx({ agents: [t1], assignments: [...fullWeek("t1", uk.id), { userId: "t1", date: MON, templateId: uk.id }] });
    expect(rules(validateWeek(c))).toContain("DOUBLE_BOOKING");
  });
});

describe("manual edits", () => {
  const base = ctx({ agents: [t1, t2], assignments: [...fullWeek("t1", uk.id), ...fullWeek("t2", es.id)] });
  it("returns only the violations the edit introduces", () => {
    const vs = validateChanges(base, [{ kind: "set", userId: "t1", date: TUE, templateId: es.id }]);
    expect(rules(vs)).toEqual(["FIXED_TIMING"]);
  });
  it("adding a weekend shift on the same timing is fine", () => {
    expect(validateChanges(base, [{ kind: "set", userId: "t1", date: SAT, templateId: uk.id }])).toEqual([]);
  });
  it("removing a weekday is rejected (weekday + 40h rules)", () => {
    const vs = validateChanges(base, [{ kind: "remove", userId: "t1", date: TUE }]);
    expect(rules(vs).sort()).toEqual(["MIN_HOURS", "WEEKDAYS"]);
  });
});

describe("swap validation", () => {
  const t3 = agent("t3", ticketing.id, "Meera (T)");
  // t1 (UK) has weekend duty, t3 (UK) and t2 (Spanish) do not.
  const base = ctx({
    agents: [t1, t2, t3, v1],
    assignments: [...fullWeek("t1", uk.id, true), ...fullWeek("t2", es.id), ...fullWeek("t3", uk.id), ...fullWeek("v1", morning.id)],
    settings: { minCoverageWeekday: 1, minCoverageWeekend: 0, leaveHoursPolicy: "COUNT" },
  });
  const sat = { userId: "t1", date: SAT, templateId: uk.id };

  it("lets a same-timing coworker cover a weekend shift", () => {
    expect(validateSwap(base, { type: "DAY", fromUserId: "t1", toUserId: "t3", fromAssignment: sat })).toEqual([]);
  });
  it("rejects a cover that would break the coworker's fixed timing", () => {
    const vs = validateSwap(base, { type: "DAY", fromUserId: "t1", toUserId: "t2", fromAssignment: sat });
    expect(rules(vs)).toContain("FIXED_TIMING");
  });
  it("rejects cross-team swaps before simulating", () => {
    const vs = validateSwap(base, { type: "DAY", fromUserId: "t1", toUserId: "v1", fromAssignment: sat });
    expect(vs).toHaveLength(1);
    expect(vs[0].rule).toBe("SAME_TEAM_SWAP");
  });
  it("rejects giving away a weekday (agent would miss a weekday)", () => {
    const tue = { userId: "t1", date: TUE, templateId: uk.id };
    const vs = validateSwap(base, { type: "DAY", fromUserId: "t1", toUserId: "t3", fromAssignment: tue });
    expect(rules(vs)).toEqual(expect.arrayContaining(["WEEKDAYS", "DOUBLE_BOOKING"]));
  });
  it("allows a whole-week timing swap between UK and Spanish agents", () => {
    const vs = validateSwap(base, { type: "WEEK", fromUserId: "t1", toUserId: "t2", fromAssignment: sat });
    expect(vs).toEqual([]);
  });
  it("rejects a week swap when both already share the timing", () => {
    const vs = validateSwap(base, { type: "WEEK", fromUserId: "t1", toUserId: "t3", fromAssignment: sat });
    expect(vs[0].message).toMatch(/same timing/);
  });
  it("rejects offering someone else's shift", () => {
    const vs = validateSwap(base, { type: "DAY", fromUserId: "t3", toUserId: "t1", fromAssignment: sat });
    expect(vs[0].message).toMatch(/your own shift/);
  });
});

describe("leave validation", () => {
  it("warns when approving leave drops a shift below minimum coverage", () => {
    const c = ctx({
      agents: [t1, t2],
      assignments: [...fullWeek("t1", uk.id), ...fullWeek("t2", uk.id)],
      settings: { minCoverageWeekday: 2, minCoverageWeekend: 0, leaveHoursPolicy: "COUNT" },
    });
    const vs = validateLeave(c, { userId: "t1", startDate: TUE, endDate: TUE, type: "CASUAL" });
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ rule: "COVERAGE", severity: "warning", date: TUE });
  });
  it("paid leave keeps the agent at 40h (no hours violation)", () => {
    const c = ctx({ agents: [t1], assignments: fullWeek("t1", uk.id) });
    expect(validateLeave(c, { userId: "t1", startDate: TUE, endDate: WED, type: "EARNED" })).toEqual([]);
  });
});
