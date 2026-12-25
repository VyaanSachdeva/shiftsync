/**
 * Synthetic Zoom activity for demos and local development (ZOOM_MOCK=true).
 * Deterministic: the same assignment always produces the same activity, so
 * repeated syncs are stable. Data produced here is stored with source MOCK.
 */
import type { ActivityEvent } from "./status";

/** Small deterministic hash → [0, 1). */
function rand(seed: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

export interface MockShift {
  assignmentId: string;
  email: string;
  startUtc: Date;
  endUtc: Date;
}

/**
 * ~84% on time, ~8% late, ~4% early leave, ~4% absent. Only events up to
 * `now` are produced, so a shift in progress shows a sign-in but no sign-out.
 */
export function mockActivity(shifts: MockShift[], now: Date): ActivityEvent[] {
  const events: ActivityEvent[] = [];
  for (const s of shifts) {
    const r = rand(s.assignmentId, 1);
    if (r < 0.04) continue; // absent
    const start = s.startUtc.getTime();
    const end = s.endUtc.getTime();
    const lateBy = r < 0.12 ? 15 + Math.floor(rand(s.assignmentId, 2) * 40) : -Math.floor(rand(s.assignmentId, 3) * 10);
    const earlyBy = r > 0.96 ? 30 + Math.floor(rand(s.assignmentId, 4) * 60) : -Math.floor(rand(s.assignmentId, 5) * 15);
    const signIn = new Date(start + lateBy * 60000);
    const signOut = new Date(end - earlyBy * 60000);
    if (signIn <= now) events.push({ email: s.email, time: signIn, type: "Sign in" });
    // Mid-shift activity (e.g. calls) so a running shift has a "last activity".
    const mid = new Date(Math.min(start + 4 * 3600000, end - 60000));
    if (mid <= now && mid > signIn) events.push({ email: s.email, time: mid, type: "Phone call" });
    if (signOut <= now) events.push({ email: s.email, time: signOut, type: "Sign out" });
  }
  return events;
}
