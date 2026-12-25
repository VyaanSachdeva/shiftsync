/**
 * Zoom report CSV parsing — pure (fallback when API access isn't available).
 *
 * Two layouts are accepted (header names are matched case-insensitively):
 *  1. Event rows (Zoom "Sign In / Sign Out" activity report export):
 *       Email, Time[, Type, …]       or   Email, Date, Time[, …]
 *  2. Summary rows (one per agent per day):
 *       Email, First Activity, Last Activity
 *
 * Timestamps without an explicit offset are read as IST. [ASSUMPTION —
 * confirm the time zone of the client's Zoom account reports.]
 */
import { DateTime } from "luxon";
import { IST } from "../domain/time";
import type { ActivityEvent } from "./status";

/** Minimal RFC 4180 CSV parser (quotes, escaped quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, ""); // strip BOM
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += c;
      continue;
    }
    if (c === '"') inQuotes = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((f) => f.trim() !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== "")) rows.push(row);
  return rows;
}

const FORMATS = [
  "yyyy-MM-dd HH:mm:ss",
  "yyyy-MM-dd HH:mm",
  "yyyy-MM-dd'T'HH:mm:ss",
  "yyyy-MM-dd'T'HH:mm",
  "MM/dd/yyyy hh:mm:ss a",
  "MM/dd/yyyy hh:mm a",
  "MM/dd/yyyy HH:mm:ss",
  "MM/dd/yyyy HH:mm",
  "dd-MM-yyyy HH:mm:ss",
  "dd-MM-yyyy HH:mm",
  "dd/MM/yyyy HH:mm:ss",
  "dd/MM/yyyy HH:mm",
  "yyyy/MM/dd HH:mm:ss",
  "yyyy/MM/dd HH:mm",
];

/** Parse a timestamp; ISO strings with offset/Z are honoured, others are IST. */
export function parseTimestamp(value: string): Date | null {
  const v = value.trim();
  if (!v) return null;
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(v)) {
    const iso = DateTime.fromISO(v, { setZone: true });
    if (iso.isValid) return iso.toUTC().toJSDate();
  }
  for (const f of FORMATS) {
    const dt = DateTime.fromFormat(v, f, { zone: IST });
    if (dt.isValid) return dt.toUTC().toJSDate();
  }
  return null;
}

export interface CsvParseResult {
  events: ActivityEvent[];
  errors: string[];
  rowsRead: number;
}

const find = (headers: string[], ...needles: string[]) =>
  headers.findIndex((h) => needles.some((n) => h.includes(n)));

export function parseZoomActivityCsv(text: string): CsvParseResult {
  const rows = parseCsv(text);
  const errors: string[] = [];
  const events: ActivityEvent[] = [];
  if (rows.length < 2) return { events, errors: ["The file has no data rows."], rowsRead: 0 };

  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const emailCol = find(headers, "email");
  if (emailCol < 0) return { events, errors: ['Missing an "Email" column.'], rowsRead: 0 };

  const firstCol = find(headers, "first activity", "first_activity", "sign in time", "first");
  const lastCol = find(headers, "last activity", "last_activity", "sign out time", "last");
  const summary = firstCol >= 0 && lastCol >= 0;
  const dateCol = headers.findIndex((h) => h === "date");
  // Prefer an exact "Time" column, then any "…time…" column, then "…date…".
  let timeCol = headers.findIndex((h) => h === "time");
  if (timeCol < 0) timeCol = headers.findIndex((h) => h.includes("time"));
  if (timeCol < 0) timeCol = headers.findIndex((h) => h.includes("date"));
  const typeCol = find(headers, "type", "activity");

  if (!summary && timeCol < 0) {
    return { events, errors: ['Missing a "Time" column (or "First Activity" / "Last Activity").'], rowsRead: 0 };
  }

  rows.slice(1).forEach((row, i) => {
    const line = i + 2;
    const email = (row[emailCol] ?? "").trim();
    if (!email) {
      errors.push(`Row ${line}: missing email.`);
      return;
    }
    const withDate = (v: string) => (dateCol >= 0 && dateCol !== timeCol && /^\d{1,2}:\d{2}/.test(v.trim()) ? `${row[dateCol].trim()} ${v.trim()}` : v);
    if (summary) {
      for (const col of [firstCol, lastCol]) {
        const raw = row[col] ?? "";
        if (!raw.trim()) continue;
        const time = parseTimestamp(withDate(raw));
        if (time) events.push({ email, time, type: col === firstCol ? "first" : "last" });
        else errors.push(`Row ${line}: couldn't read time "${raw}".`);
      }
    } else {
      const raw = row[timeCol] ?? "";
      const time = parseTimestamp(withDate(raw));
      if (time) events.push({ email, time, type: typeCol >= 0 ? row[typeCol]?.trim() : undefined });
      else errors.push(`Row ${line}: couldn't read time "${raw}".`);
    }
  });

  return { events, errors, rowsRead: rows.length - 1 };
}
