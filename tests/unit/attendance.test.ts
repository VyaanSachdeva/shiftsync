import { activityForShift, computeAttendance } from "../../src/lib/attendance/status";
import { mockActivity } from "../../src/lib/attendance/mock";

const start = new Date("2027-01-04T07:00:00Z"); // 12:30 IST
const end = new Date("2027-01-04T16:00:00Z"); // 21:30 IST
const rules = { graceMinutes: 10, absentAfterMinutes: 120, earlyLeaveMinutes: 15 };
const at = (iso: string) => new Date(iso);
const after = at("2027-01-04T20:00:00Z");

const run = (first: string | null, last: string | null, now = after, onLeave = false) =>
  computeAttendance({ startUtc: start, endUtc: end, firstActivity: first ? at(first) : null, lastActivity: last ? at(last) : null, onLeave, now, rules });

describe("computeAttendance", () => {
  it("PRESENT when on time and stays to the end", () => {
    expect(run("2027-01-04T06:55:00Z", "2027-01-04T16:02:00Z")).toMatchObject({ status: "PRESENT", lateMinutes: 0, earlyLeaveMinutes: 0, workedMinutes: 547 });
  });
  it("PRESENT within the grace period", () => {
    expect(run("2027-01-04T07:10:00Z", "2027-01-04T16:00:00Z").status).toBe("PRESENT");
  });
  it("LATE after the grace period", () => {
    expect(run("2027-01-04T07:25:00Z", "2027-01-04T16:00:00Z")).toMatchObject({ status: "LATE", lateMinutes: 25 });
  });
  it("EARLY_LEAVE when leaving before end minus tolerance", () => {
    expect(run("2027-01-04T07:00:00Z", "2027-01-04T15:00:00Z")).toMatchObject({ status: "EARLY_LEAVE", earlyLeaveMinutes: 60 });
  });
  it("LATE takes precedence over EARLY_LEAVE but both are recorded", () => {
    expect(run("2027-01-04T07:30:00Z", "2027-01-04T15:00:00Z")).toMatchObject({ status: "LATE", lateMinutes: 30, earlyLeaveMinutes: 60 });
  });
  it("ABSENT with no activity after the absent threshold", () => {
    expect(run(null, null).status).toBe("ABSENT");
  });
  it("PENDING with no activity before the absent threshold", () => {
    expect(run(null, null, at("2027-01-04T08:00:00Z")).status).toBe("PENDING");
  });
  it("ABSENT when first activity is beyond the absent threshold", () => {
    expect(run("2027-01-04T09:30:00Z", "2027-01-04T16:00:00Z").status).toBe("ABSENT");
  });
  it("ON_LEAVE overrides everything", () => {
    expect(run("2027-01-04T07:00:00Z", "2027-01-04T16:00:00Z", after, true).status).toBe("ON_LEAVE");
  });
  it("does not flag early leave while the shift is still running", () => {
    expect(run("2027-01-04T07:00:00Z", "2027-01-04T09:00:00Z", at("2027-01-04T10:00:00Z")).status).toBe("PRESENT");
  });
});

describe("activityForShift", () => {
  const events = [
    { email: "riya@x.com", time: at("2027-01-04T06:50:00Z") },
    { email: "RIYA@x.com", time: at("2027-01-04T12:00:00Z") },
    { email: "riya@x.com", time: at("2027-01-04T16:05:00Z") },
    { email: "riya@x.com", time: at("2027-01-05T07:00:00Z") }, // next day's shift
    { email: "kabir@x.com", time: at("2027-01-04T05:00:00Z") },
  ];
  it("takes first/last events for that email within the shift window (case-insensitive)", () => {
    expect(activityForShift(events, "riya@x.com", start, end)).toEqual({
      firstActivity: at("2027-01-04T06:50:00Z"),
      lastActivity: at("2027-01-04T16:05:00Z"),
    });
  });
  it("returns nulls when there is no activity", () => {
    expect(activityForShift(events, "nobody@x.com", start, end)).toEqual({ firstActivity: null, lastActivity: null });
  });
});

describe("mockActivity", () => {
  it("is deterministic and never produces future events", () => {
    const shifts = Array.from({ length: 50 }, (_, i) => ({ assignmentId: `a${i}`, email: `u${i}@x.com`, startUtc: start, endUtc: end }));
    const now = at("2027-01-04T10:00:00Z");
    const a = mockActivity(shifts, now);
    expect(mockActivity(shifts, now)).toEqual(a);
    expect(a.every((e) => e.time <= now)).toBe(true);
    expect(a.length).toBeGreaterThan(40);
  });
});
