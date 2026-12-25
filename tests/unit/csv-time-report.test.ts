import { parseCsv, parseTimestamp, parseZoomActivityCsv } from "../../src/lib/attendance/csv";
import {
  addDays, dayOfWeek, isWeekendDate, shiftInstants, templatePaidMinutes, weekDates, weekStartOf, zoneEquivalents,
} from "../../src/lib/domain/time";
import { buildMonthlyReport } from "../../src/lib/reports/monthly";

describe("time helpers", () => {
  it("finds the Monday of a week", () => {
    expect(weekStartOf("2027-01-07")).toBe("2027-01-04");
    expect(weekStartOf("2027-01-10")).toBe("2027-01-04"); // Sunday
    expect(weekStartOf("2027-01-04")).toBe("2027-01-04");
  });
  it("lists 7 days and detects weekends", () => {
    const days = weekDates("2027-01-04");
    expect(days).toHaveLength(7);
    expect(days.filter(isWeekendDate)).toEqual(["2027-01-09", "2027-01-10"]);
    expect(dayOfWeek("2027-01-04")).toBe(1);
    expect(addDays("2027-12-31", 1)).toBe("2028-01-01");
  });
  it("converts IST shift times to UTC", () => {
    const { startUtc, endUtc } = shiftInstants("2027-01-04", "12:30", "21:30");
    expect(startUtc.toISOString()).toBe("2027-01-04T07:00:00.000Z");
    expect(endUtc.toISOString()).toBe("2027-01-04T16:00:00.000Z");
  });
  it("handles overnight shifts", () => {
    const { startUtc, endUtc } = shiftInstants("2027-01-04", "22:00", "07:00");
    expect(startUtc.toISOString()).toBe("2027-01-04T16:30:00.000Z");
    expect(endUtc.toISOString()).toBe("2027-01-05T01:30:00.000Z");
  });
  it("computes paid minutes excluding break", () => {
    expect(templatePaidMinutes({ startTimeIST: "12:30", endTimeIST: "21:30", breakMinutes: 60 })).toBe(480);
    expect(templatePaidMinutes({ startTimeIST: "22:00", endTimeIST: "07:00", breakMinutes: 60 })).toBe(480);
  });
  it("shows UK/Spanish equivalents with daylight saving", () => {
    const winter = shiftInstants("2027-01-04", "12:30", "21:30");
    expect(zoneEquivalents(winter.startUtc, winter.endUtc)).toEqual({
      ist: "12:30–21:30 IST",
      uk: "07:00–16:00 GMT",
      spain: "08:00–17:00 GMT+1",
    });
    const summer = shiftInstants("2027-07-05", "12:30", "21:30");
    const z = zoneEquivalents(summer.startUtc, summer.endUtc);
    expect(z.uk).toBe("08:00–17:00 GMT+1");
    expect(z.spain).toBe("09:00–18:00 GMT+2");
  });
});

describe("CSV parsing", () => {
  it("handles quotes, escaped quotes, CRLF and BOM", () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, y","say ""hi"""\r\n')).toEqual([["a", "b"], ["x, y", 'say "hi"']]);
  });
  it("parses timestamps as IST unless an offset is given", () => {
    expect(parseTimestamp("2027-01-04 12:30:00")?.toISOString()).toBe("2027-01-04T07:00:00.000Z");
    expect(parseTimestamp("01/04/2027 12:30 PM")?.toISOString()).toBe("2027-01-04T07:00:00.000Z");
    expect(parseTimestamp("2027-01-04T07:00:00Z")?.toISOString()).toBe("2027-01-04T07:00:00.000Z");
    expect(parseTimestamp("not a date")).toBeNull();
  });
  it("reads the Zoom sign-in/sign-out event layout", () => {
    const r = parseZoomActivityCsv("Email,Time,Type\nriya@x.com,2027-01-04 12:25:00,Sign in\nriya@x.com,2027-01-04 21:35:00,Sign out\n");
    expect(r.errors).toEqual([]);
    expect(r.events).toHaveLength(2);
    expect(r.events[0]).toMatchObject({ email: "riya@x.com", type: "Sign in" });
  });
  it("reads separate Date and Time columns", () => {
    const r = parseZoomActivityCsv("User Email,Date,Time\nriya@x.com,2027-01-04,12:25\n");
    expect(r.events[0].time.toISOString()).toBe("2027-01-04T06:55:00.000Z");
  });
  it("reads the summary layout (first/last activity)", () => {
    const r = parseZoomActivityCsv("Email,First Activity,Last Activity\nriya@x.com,2027-01-04 12:25,2027-01-04 21:35\n");
    expect(r.events.map((e) => e.type)).toEqual(["first", "last"]);
  });
  it("reports helpful errors", () => {
    expect(parseZoomActivityCsv("Name,Time\nRiya,12:00\n").errors[0]).toMatch(/Email/);
    expect(parseZoomActivityCsv("Email,Time\nriya@x.com,garbage\n").errors[0]).toMatch(/Row 2/);
  });
});

describe("monthly report", () => {
  it("aggregates hours, lates, absences, leave days and weekends", () => {
    const rows = buildMonthlyReport(
      [{ id: "u1", name: "Riya", email: "r@x.com", team: "Ticketing" }],
      [
        { userId: "u1", date: "2027-01-04", paidMinutes: 480, isWeekend: false, status: "PRESENT", workedMinutes: 540, lateMinutes: 0 },
        { userId: "u1", date: "2027-01-05", paidMinutes: 480, isWeekend: false, status: "LATE", workedMinutes: 500, lateMinutes: 20 },
        { userId: "u1", date: "2027-01-06", paidMinutes: 480, isWeekend: false, status: "ABSENT", workedMinutes: 0, lateMinutes: 0 },
        { userId: "u1", date: "2027-01-09", paidMinutes: 480, isWeekend: true, status: "PRESENT", workedMinutes: 540, lateMinutes: 0 },
        { userId: "u1", date: "2027-01-10", paidMinutes: 480, isWeekend: true, status: "EARLY_LEAVE", workedMinutes: 400, lateMinutes: 0 },
        { userId: "u1", date: "2027-02-01", paidMinutes: 480, isWeekend: false, status: "PRESENT", workedMinutes: 540, lateMinutes: 0 },
      ],
      [{ userId: "u1", startDate: "2027-01-07", endDate: "2027-01-10", type: "CASUAL" }],
      { start: "2027-01-01", end: "2027-01-31" },
    );
    expect(rows[0]).toMatchObject({
      shifts: 5, scheduledHours: 40, workedHours: 33, presentDays: 4, lates: 1, lateMinutes: 20,
      earlyLeaves: 1, absences: 1, leaveDays: 2, weekendsWorked: 1,
    });
  });
});
