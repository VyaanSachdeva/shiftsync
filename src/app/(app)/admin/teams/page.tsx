import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, cx, input, label, PageHeader, shiftCode, shiftTone, Table, td, th } from "@/components/ui";
import { requireAdmin } from "@/server/auth/dal";
import { prisma } from "@/server/db";
import { saveTeamAction, saveTemplateAction } from "@/app/actions/admin";
import { shiftInstants, templatePaidMinutes, todayIST, zoneEquivalents } from "@/lib/domain/time";
import { PATTERN_LABEL, type ShiftPattern } from "@/lib/domain/types";

export const metadata: Metadata = { title: "Teams & shifts" };

const PATTERNS: ShiftPattern[] = ["MORNING", "UK_IST", "SPANISH_IST"];

export default async function TeamsPage() {
  await requireAdmin();
  const [teams, templates] = await Promise.all([
    prisma.team.findMany({ include: { _count: { select: { users: true } } }, orderBy: { displayName: "asc" } }),
    prisma.shiftTemplate.findMany({ orderBy: { startTimeIST: "asc" } }),
  ]);
  const today = todayIST();
  return (
    <>
      <PageHeader title="Teams & shift templates" subtitle="Team rules feed the rule engine: which timings a team may work and whether night shifts are allowed." />
      <div className="mb-6 grid gap-4 md:grid-cols-2">
        {teams.map((t) => (
          <Card key={t.id} title={<>{t.displayName} <span className="font-normal text-slate-500">· {t._count.users} people</span></>}>
            <ActionForm action={saveTeamAction} submitLabel="Save team rules">
              <input type="hidden" name="id" value={t.id} />
              <label className="block"><span className={label}>Display name</span><input name="displayName" defaultValue={t.displayName} className={input} /></label>
              <fieldset><legend className={label}>Allowed timings</legend>
                <div className="flex flex-wrap gap-4 text-sm">
                  {PATTERNS.map((p) => <label key={p} className="flex items-center gap-2"><input type="checkbox" name={p} defaultChecked={t.allowedPatterns.includes(p)} /> {PATTERN_LABEL[p]}</label>)}
                </div>
              </fieldset>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="allowNight" defaultChecked={t.allowNight} /> Night shifts allowed</label>
            </ActionForm>
          </Card>
        ))}
      </div>
      <Card title="Shift templates" className="mb-6">
        <Table>
          <thead><tr><th className={th}>Template</th><th className={th}>IST</th><th className={th}>UK today</th><th className={th}>Spain today</th><th className={th}>Paid</th><th className={th}>Status</th><th className={th}>Edit</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {templates.map((t) => {
              const i = shiftInstants(today, t.startTimeIST, t.endTimeIST);
              const z = zoneEquivalents(i.startUtc, i.endUtc);
              return (
                <tr key={t.id}>
                  <td className={td}><span className={cx("mr-2 rounded border px-1 text-xs font-semibold", shiftTone(t.pattern, t.isNight))}>{shiftCode(t.pattern, t.isNight)}</span>{t.name}<div className="text-xs text-slate-400">{PATTERN_LABEL[t.pattern]}{t.isNight && " · night"}</div></td>
                  <td className={td}>{z.ist}</td><td className={td}>{z.uk}</td><td className={td}>{z.spain}</td>
                  <td className={td}>{templatePaidMinutes(t) / 60}h <span className="text-xs text-slate-400">({t.breakMinutes}m break)</span></td>
                  <td className={td}>{t.active ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>}</td>
                  <td className={td}>
                    <details><summary className="cursor-pointer text-sm text-indigo-600">Edit</summary>
                      <div className="mt-2 w-72"><TemplateForm t={t} /></div>
                    </details>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Table>
        <p className="mt-3 text-xs text-slate-500">Times are fixed in IST. UK/Spain columns show today&apos;s equivalents and shift by one hour when daylight saving changes.</p>
      </Card>
      <Card title="Add a template"><TemplateForm /></Card>
    </>
  );
}

function TemplateForm({ t }: { t?: Awaited<ReturnType<typeof prisma.shiftTemplate.findMany>>[number] }) {
  return (
    <ActionForm action={saveTemplateAction} submitLabel={t ? "Save template" : "Add template"}>
      {t && <input type="hidden" name="id" value={t.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block"><span className={label}>Name</span><input name="name" defaultValue={t?.name} required className={input} /></label>
        <label className="block"><span className={label}>Pattern</span><select name="pattern" defaultValue={t?.pattern ?? "UK_IST"} className={input}>{PATTERNS.map((p) => <option key={p} value={p}>{PATTERN_LABEL[p]}</option>)}</select></label>
        <label className="block"><span className={label}>Start (IST)</span><input name="startTimeIST" type="time" defaultValue={t?.startTimeIST ?? "09:00"} required className={input} /></label>
        <label className="block"><span className={label}>End (IST)</span><input name="endTimeIST" type="time" defaultValue={t?.endTimeIST ?? "18:00"} required className={input} /></label>
        <label className="block"><span className={label}>Unpaid break (min)</span><input name="breakMinutes" type="number" min={0} max={180} defaultValue={t?.breakMinutes ?? 60} className={input} /></label>
      </div>
      <div className="flex gap-4 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" name="isNight" defaultChecked={t?.isNight} /> Night shift</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="active" defaultChecked={t?.active ?? true} /> Active</label>
      </div>
    </ActionForm>
  );
}
