/**
 * Time-zone helpers.
 *
 * Storage rule: instants are UTC; calendar dates are IST dates ("YYYY-MM-DD").
 * Shift templates are defined in IST wall-clock time. UK and Spanish
 * equivalents are derived with the IANA zones Europe/London and Europe/Madrid,
 * so daylight-saving changes (BST / CEST) are handled automatically.
 */
import { DateTime } from "luxon";
import type { DomainTemplate, ISODate } from "./types";

export const IST = "Asia/Kolkata";
export const UK = "Europe/London";
export const SPAIN = "Europe/Madrid";

/** Paid hours credited for one day of approved (paid) leave. [ASSUMPTION] */
export const LEAVE_DAY_CREDIT_MINUTES = 8 * 60;

const ISO = "yyyy-MM-dd";

function d(date: ISODate): DateTime {
  const dt = DateTime.fromFormat(date, ISO, { zone: IST });
  if (!dt.isValid) throw new Error(`Invalid date: ${date}`);
  return dt;
}

/** Today's date in IST. */
export function todayIST(now: Date = new Date()): ISODate {
  return DateTime.fromJSDate(now).setZone(IST).toFormat(ISO);
}

export function isValidISODate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && DateTime.fromFormat(value, ISO).isValid;
}

export function addDays(date: ISODate, days: number): ISODate {
  return d(date).plus({ days }).toFormat(ISO);
}

/** Monday of the week containing `date`. */
export function weekStartOf(date: ISODate): ISODate {
  const dt = d(date);
  return dt.minus({ days: dt.weekday - 1 }).toFormat(ISO);
}

/** The 7 dates Mon..Sun of the week starting at `weekStart`. */
export function weekDates(weekStart: ISODate): ISODate[] {
  return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
}

/** 1 = Monday … 7 = Sunday */
export function dayOfWeek(date: ISODate): number {
  return d(date).weekday;
}

export function isWeekendDate(date: ISODate): boolean {
  return dayOfWeek(date) >= 6;
}

/** All dates from start to end inclusive. */
export function datesBetween(start: ISODate, end: ISODate): ISODate[] {
  const out: ISODate[] = [];
  for (let cur = start; cur <= end; cur = addDays(cur, 1)) out.push(cur);
  return out;
}

export function compareDates(a: ISODate, b: ISODate): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** "Mon 6 Jan" style label. */
export function formatDateLabel(date: ISODate): string {
  return d(date).toFormat("ccc d LLL");
}

export function formatDateLong(date: ISODate): string {
  return d(date).toFormat("cccc, d LLLL yyyy");
}

function parseHHmm(value: string): { h: number; m: number } {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) throw new Error(`Invalid time "${value}" (expected HH:mm)`);
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) throw new Error(`Invalid time "${value}"`);
  return { h, m };
}

export function isValidHHmm(value: string): boolean {
  try {
    parseHHmm(value);
    return true;
  } catch {
    return false;
  }
}

/**
 * Concrete UTC start/end of a shift that starts on IST `date`.
 * If the end time is not after the start time the shift ends the next day.
 */
export function shiftInstants(
  date: ISODate,
  startTimeIST: string,
  endTimeIST: string,
): { startUtc: Date; endUtc: Date } {
  const s = parseHHmm(startTimeIST);
  const e = parseHHmm(endTimeIST);
  const start = d(date).set({ hour: s.h, minute: s.m });
  let end = d(date).set({ hour: e.h, minute: e.m });
  if (end <= start) end = end.plus({ days: 1 });
  return { startUtc: start.toUTC().toJSDate(), endUtc: end.toUTC().toJSDate() };
}

/** Total length of a template in minutes (including break). */
export function templateDurationMinutes(t: Pick<DomainTemplate, "startTimeIST" | "endTimeIST">): number {
  const s = parseHHmm(t.startTimeIST);
  const e = parseHHmm(t.endTimeIST);
  let mins = e.h * 60 + e.m - (s.h * 60 + s.m);
  if (mins <= 0) mins += 24 * 60;
  return mins;
}

/** Paid minutes of a template = duration minus unpaid break. */
export function templatePaidMinutes(
  t: Pick<DomainTemplate, "startTimeIST" | "endTimeIST" | "breakMinutes">,
): number {
  return Math.max(0, templateDurationMinutes(t) - t.breakMinutes);
}

/** Format a UTC instant as HH:mm in a zone. */
export function formatTime(instant: Date, zone: string): string {
  return DateTime.fromJSDate(instant).setZone(zone).toFormat("HH:mm");
}

export function formatDateTime(instant: Date, zone: string = IST): string {
  return DateTime.fromJSDate(instant).setZone(zone).toFormat("d LLL yyyy, HH:mm");
}

/** Short zone abbreviation at that instant, e.g. GMT/BST, CET/CEST. */
export function zoneAbbrev(instant: Date, zone: string): string {
  if (zone === IST) return "IST";
  return DateTime.fromJSDate(instant).setZone(zone).toFormat("ZZZZ");
}

export interface ZoneTimes {
  ist: string;
  uk: string;
  spain: string;
}

/** "12:30–21:30 IST" plus the UK and Spanish equivalents, DST-aware. */
export function zoneEquivalents(startUtc: Date, endUtc: Date): ZoneTimes {
  const fmt = (zone: string) =>
    `${formatTime(startUtc, zone)}–${formatTime(endUtc, zone)} ${zoneAbbrev(startUtc, zone)}`;
  return { ist: fmt(IST), uk: fmt(UK), spain: fmt(SPAIN) };
}

/** Convert a Prisma @db.Date value (UTC midnight) to an ISODate. */
export function dbDateToISO(value: Date): ISODate {
  return value.toISOString().slice(0, 10);
}

/** Convert an ISODate to the Date Prisma expects for a @db.Date column. */
export function isoToDbDate(value: ISODate): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/** Minutes between two instants (b - a). */
export function minutesBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / 60000);
}

/** First and last date of the month containing `date` ("YYYY-MM"). */
export function monthRange(month: string): { start: ISODate; end: ISODate } {
  const dt = DateTime.fromFormat(month, "yyyy-MM", { zone: IST });
  if (!dt.isValid) throw new Error(`Invalid month: ${month}`);
  return { start: dt.startOf("month").toFormat(ISO), end: dt.endOf("month").toFormat(ISO) };
}
