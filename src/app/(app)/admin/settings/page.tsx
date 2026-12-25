import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, input, label, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/server/auth/dal";
import { getSettings } from "@/server/services/core";
import { zoomMode } from "@/server/services/zoom";
import { saveSettingsAction } from "@/app/actions/admin";

export const metadata: Metadata = { title: "Settings" };

function Num({ name, labelText, value, hint, min, max }: { name: string; labelText: string; value: number; hint?: string; min: number; max: number }) {
  return (
    <label className="block">
      <span className={label}>{labelText}</span>
      <input name={name} type="number" min={min} max={max} defaultValue={value} className={input} required />
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export default async function SettingsPage() {
  await requireAdmin();
  const s = await getSettings();
  const mode = zoomMode();
  return (
    <>
      <PageHeader title="Settings" subtitle="Values marked TBD are assumptions until confirmed with the client." />
      <ActionForm action={saveSettingsAction} submitLabel="Save settings">
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Attendance">
            <div className="grid gap-4 sm:grid-cols-2">
              <Num name="graceMinutes" labelText="Lateness grace (min) · TBD" value={s.graceMinutes} min={0} max={120} hint="Late if first activity is later than start + grace." />
              <Num name="absentAfterMinutes" labelText="Absent after (min)" value={s.absentAfterMinutes} min={15} max={600} hint="No activity by start + this = absent." />
              <Num name="earlyLeaveMinutes" labelText="Early-leave tolerance (min)" value={s.earlyLeaveMinutes} min={0} max={240} />
              <Num name="zoomSyncInterval" labelText="Zoom sync interval (min)" value={s.zoomSyncInterval} min={5} max={1440} hint="Set the matching schedule in your cron (see deployment guide)." />
            </div>
          </Card>
          <Card title="Roster rules">
            <div className="grid gap-4 sm:grid-cols-2">
              <Num name="minCoverageWeekday" labelText="Min agents per shift, weekday · TBD" value={s.minCoverageWeekday} min={0} max={30} />
              <Num name="minCoverageWeekend" labelText="Min agents per shift, weekend · TBD" value={s.minCoverageWeekend} min={0} max={30} hint="Also the number of weekend-duty agents picked per timing." />
              <Num name="weekendLookbackWeeks" labelText="Weekend fairness window (weeks)" value={s.weekendLookbackWeeks} min={1} max={52} />
              <label className="block"><span className={label}>Preference priority rule</span>
                <select name="priorityRule" defaultValue={s.priorityRule} className={input}>
                  <option value="SENIORITY">Seniority (join date)</option><option value="ROTATION">Rotation (denied last week first)</option><option value="FIRST_COME">First come, first served</option>
                </select>
              </label>
              <label className="block sm:col-span-2"><span className={label}>Approved leave and the 40h minimum</span>
                <select name="leaveHoursPolicy" defaultValue={s.leaveHoursPolicy} className={input}>
                  <option value="COUNT">Paid leave counts as 8h per day (unpaid leave reduces the minimum)</option>
                  <option value="EXCUSE">All leave reduces the minimum pro rata</option>
                </select>
              </label>
            </div>
          </Card>
        </div>
      </ActionForm>
      <Card title="Zoom Workplace connection" className="mt-6">
        <p className="text-sm text-slate-600">Status: {mode === "api" ? <Badge tone="green">Zoom API configured</Badge> : mode === "mock" ? <Badge tone="amber">Demo data (ZOOM_MOCK=true)</Badge> : <Badge tone="red">Not configured</Badge>}</p>
        <p className="mt-2 text-sm text-slate-500">Credentials are read from environment variables (<code>ZOOM_ACCOUNT_ID</code>, <code>ZOOM_CLIENT_ID</code>, <code>ZOOM_CLIENT_SECRET</code>) and are never stored in the database or shown here.</p>
      </Card>
    </>
  );
}
