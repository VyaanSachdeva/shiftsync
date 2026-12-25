import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, input, label, PageHeader, Table, td, th } from "@/components/ui";
import { requireAdmin } from "@/server/auth/dal";
import { prisma } from "@/server/db";
import { saveUserAction } from "@/app/actions/admin";
import { dbDateToISO, todayIST } from "@/lib/domain/time";

export const metadata: Metadata = { title: "Users" };

type U = Awaited<ReturnType<typeof prisma.user.findMany<{ include: { team: true } }>>>[number];
type T = Awaited<ReturnType<typeof prisma.team.findMany>>[number];

function UserFields({ u, teams }: { u?: U; teams: T[] }) {
  return (
    <>
      {u && <input type="hidden" name="id" value={u.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block"><span className={label}>Name</span><input name="name" defaultValue={u?.name} required className={input} /></label>
        <label className="block"><span className={label}>Login email</span><input name="email" type="email" defaultValue={u?.email} required className={input} /></label>
        <label className="block"><span className={label}>Zoom email (for attendance)</span><input name="zoomEmail" type="email" defaultValue={u?.zoomEmail ?? ""} className={input} placeholder="same as login if blank" /></label>
        <label className="block"><span className={label}>Role</span><select name="role" defaultValue={u?.role ?? "USER"} className={input}><option value="USER">User (agent)</option><option value="ADMIN">Admin</option></select></label>
        <label className="block"><span className={label}>Team</span><select name="teamId" defaultValue={u?.teamId ?? ""} className={input}><option value="">— none (admins) —</option>{teams.map((t) => <option key={t.id} value={t.id}>{t.displayName}</option>)}</select></label>
        <label className="block"><span className={label}>Join date (seniority)</span><input name="joinDate" type="date" defaultValue={u ? dbDateToISO(u.joinDate) : todayIST()} required className={input} /></label>
        <label className="block"><span className={label}>Contract min hours / week</span><input name="contractMinHours" type="number" min={1} max={80} defaultValue={u?.contractMinHours ?? 40} className={input} /></label>
        <label className="block"><span className={label}>{u ? "Reset password (optional)" : "Initial password"}</span><input name="password" type="password" minLength={8} required={!u} className={input} autoComplete="new-password" /></label>
      </div>
      {u && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={u.active} /> Active (can sign in and be scheduled)</label>}
    </>
  );
}

export default async function UsersPage() {
  await requireAdmin();
  const [users, teams] = await Promise.all([
    prisma.user.findMany({ include: { team: true }, orderBy: [{ role: "desc" }, { name: "asc" }] }),
    prisma.team.findMany({ orderBy: { displayName: "asc" } }),
  ]);
  return (
    <>
      <PageHeader title="Users" subtitle={`${users.filter((u) => u.role === "USER" && u.active).length} active agents · ${users.filter((u) => u.role === "ADMIN").length} admins`} />
      <Card title="Add a user" className="mb-6">
        <ActionForm action={saveUserAction} submitLabel="Create user"><UserFields teams={teams} /></ActionForm>
      </Card>
      <Card title="All users">
        <Table>
          <thead><tr><th className={th}>Name</th><th className={th}>Email</th><th className={th}>Team</th><th className={th}>Role</th><th className={th}>Status</th><th className={th}>Edit</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {users.map((u) => (
              <tr key={u.id}>
                <td className={td}><div className="font-medium">{u.name}</div><div className="text-xs text-slate-400">joined {dbDateToISO(u.joinDate)} · {u.contractMinHours}h</div></td>
                <td className={td}>{u.email}{u.zoomEmail && u.zoomEmail !== u.email && <div className="text-xs text-slate-400">Zoom: {u.zoomEmail}</div>}</td>
                <td className={td}>{u.team?.displayName ?? "—"}</td>
                <td className={td}>{u.role === "ADMIN" ? <Badge tone="violet">Admin</Badge> : <Badge>User</Badge>}</td>
                <td className={td}>{u.active ? <Badge tone="green">Active</Badge> : <Badge tone="red">Inactive</Badge>}</td>
                <td className={td}>
                  <details><summary className="cursor-pointer text-sm text-indigo-600">Edit</summary>
                    <div className="mt-2 w-[min(36rem,80vw)]"><ActionForm action={saveUserAction} submitLabel="Save"><UserFields u={u} teams={teams} /></ActionForm></div>
                  </details>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </>
  );
}
