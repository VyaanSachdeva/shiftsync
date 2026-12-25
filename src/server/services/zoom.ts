/**
 * Zoom Workplace REST API client (Server-to-Server OAuth app).
 *
 * Setup (Zoom App Marketplace → Develop → Build App → Server-to-Server OAuth):
 *   - Scopes: report:read:admin  (sign-in / sign-out activity report)
 *             phone:read:admin   (optional, Zoom Phone call logs)
 *   - Put Account ID / Client ID / Client Secret in environment variables.
 *
 * Activity used for attendance:
 *   GET /v2/report/activities  → users' Zoom client sign-in / sign-out events
 *   GET /v2/phone/call_logs    → optional (ZOOM_INCLUDE_PHONE=true); verify the
 *                                 field names against your account before use.
 */
import type { ActivityEvent } from "@/lib/attendance/status";

const TOKEN_URL = "https://zoom.us/oauth/token";
const API = "https://api.zoom.us/v2";

export type ZoomMode = "api" | "mock" | "disabled";

export function zoomMode(): ZoomMode {
  if (process.env.ZOOM_ACCOUNT_ID && process.env.ZOOM_CLIENT_ID && process.env.ZOOM_CLIENT_SECRET) return "api";
  if (process.env.ZOOM_MOCK === "true") return "mock";
  return "disabled";
}

let cached: { token: string; expiresAt: number } | null = null;

async function accessToken(): Promise<string> {
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
  const basic = Buffer.from(`${process.env.ZOOM_CLIENT_ID}:${process.env.ZOOM_CLIENT_SECRET}`).toString("base64");
  const url = `${TOKEN_URL}?grant_type=account_credentials&account_id=${encodeURIComponent(process.env.ZOOM_ACCOUNT_ID ?? "")}`;
  const res = await fetch(url, { method: "POST", headers: { Authorization: `Basic ${basic}` }, cache: "no-store" });
  if (!res.ok) throw new Error(`Zoom OAuth failed (${res.status}): ${await res.text()}`);
  const body = (await res.json()) as { access_token: string; expires_in: number };
  cached = { token: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 };
  return cached.token;
}

async function getPaged<T>(path: string, params: Record<string, string>, listKey: string): Promise<T[]> {
  const out: T[] = [];
  let next = "";
  for (let page = 0; page < 100; page++) {
    const qs = new URLSearchParams({ ...params, page_size: "300", ...(next ? { next_page_token: next } : {}) });
    const res = await fetch(`${API}${path}?${qs}`, { headers: { Authorization: `Bearer ${await accessToken()}` }, cache: "no-store" });
    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, 1500)); // rate limited — back off and retry this page
      continue;
    }
    if (!res.ok) throw new Error(`Zoom API ${path} failed (${res.status}): ${await res.text()}`);
    const body = (await res.json()) as Record<string, unknown>;
    out.push(...((body[listKey] as T[]) ?? []));
    next = String(body.next_page_token ?? "");
    if (!next) break;
  }
  return out;
}

/** Sign-in / sign-out events between two UTC dates (YYYY-MM-DD, inclusive). */
export async function fetchSignInActivity(from: string, to: string): Promise<ActivityEvent[]> {
  type Log = { email?: string; time?: string; type?: string };
  const logs = await getPaged<Log>("/report/activities", { from, to }, "activity_logs");
  return logs
    .filter((l) => l.email && l.time)
    .map((l) => ({ email: l.email!, time: new Date(l.time!), type: l.type }))
    .filter((e) => !Number.isNaN(e.time.getTime()));
}

/** Optional: Zoom Phone call logs as additional activity. */
export async function fetchPhoneActivity(from: string, to: string): Promise<ActivityEvent[]> {
  type Call = Record<string, unknown>;
  const calls = await getPaged<Call>("/phone/call_logs", { from, to, type: "all" }, "call_logs");
  const events: ActivityEvent[] = [];
  for (const c of calls) {
    const time = new Date(String(c.date_time ?? c.start_time ?? ""));
    if (Number.isNaN(time.getTime())) continue;
    for (const key of ["caller_email", "callee_email", "user_email", "email"]) {
      const email = c[key];
      if (typeof email === "string" && email.includes("@")) events.push({ email, time, type: "Phone call" });
    }
  }
  return events;
}

export async function fetchZoomActivity(from: string, to: string): Promise<ActivityEvent[]> {
  const events = await fetchSignInActivity(from, to);
  if (process.env.ZOOM_INCLUDE_PHONE === "true") events.push(...(await fetchPhoneActivity(from, to)));
  return events;
}
