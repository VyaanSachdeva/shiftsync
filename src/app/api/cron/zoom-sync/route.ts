/**
 * Scheduled Zoom attendance sync (FR9).
 * Vercel Cron calls this with "Authorization: Bearer $CRON_SECRET".
 * Can also be triggered by GitHub Actions / cron-job.org on the Hobby plan.
 */
import { timingSafeEqual } from "node:crypto";
import { syncRecent } from "@/server/services/attendance";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorised(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function GET(req: Request) {
  if (!authorised(req)) return Response.json({ error: "Unauthorised" }, { status: 401 });
  const result = await syncRecent(null);
  return Response.json(result, { status: result.ok ? 200 : 500 });
}
