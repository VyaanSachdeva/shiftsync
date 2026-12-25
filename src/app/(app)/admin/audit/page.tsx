import type { Metadata } from "next";
import Link from "next/link";
import { btn, Card, EmptyState, input, PageHeader, Table, td, th } from "@/components/ui";
import { requireAdmin } from "@/server/auth/dal";
import { prisma } from "@/server/db";
import { str } from "@/server/queries";
import { formatDateTime } from "@/lib/domain/time";

export const metadata: Metadata = { title: "Audit log" };

const PAGE = 50;

/** FR13: who changed what, when and why. */
export default async function AuditPage({ searchParams }: PageProps<"/admin/audit">) {
  await requireAdmin();
  const sp = await searchParams;
  const action = str(sp.action);
  const page = Math.max(1, Number(str(sp.page)) || 1);
  const where = action ? { action } : {};
  const [logs, total, actions] = await Promise.all([
    prisma.auditLog.findMany({ where, include: { actor: true }, orderBy: { timestamp: "desc" }, take: PAGE, skip: (page - 1) * PAGE }),
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({ distinct: ["action"], select: { action: true }, orderBy: { action: "asc" } }),
  ]);
  return (
    <>
      <PageHeader title="Audit log" subtitle={`${total} entries`} />
      <Card className="mb-4">
        <form method="get" className="flex flex-wrap items-end gap-2">
          <select name="action" defaultValue={action} className={`${input} !w-64`} aria-label="Action">
            <option value="">All actions</option>{actions.map((a) => <option key={a.action} value={a.action}>{a.action}</option>)}
          </select>
          <button className={btn.secondary} type="submit">Filter</button>
        </form>
      </Card>
      <Card>
        {logs.length === 0 ? <EmptyState title="No entries." /> : (
          <Table>
            <thead><tr><th className={th}>When</th><th className={th}>Who</th><th className={th}>Action</th><th className={th}>Why</th><th className={th}>Details</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className={`${td} whitespace-nowrap`}>{formatDateTime(l.timestamp)}</td>
                  <td className={td}>{l.actor?.name ?? <span className="text-slate-400">system</span>}</td>
                  <td className={td}><code className="text-xs">{l.action}</code><div className="text-xs text-slate-400">{l.entity}</div></td>
                  <td className={td}>{l.reason ?? "—"}</td>
                  <td className={td}><details><summary className="cursor-pointer text-xs text-indigo-600">view</summary><pre className="mt-1 max-w-md overflow-x-auto whitespace-pre-wrap rounded bg-slate-50 p-2 text-[11px]">{JSON.stringify(l.change, null, 2)}</pre></details></td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <div className="mt-4 flex justify-between text-sm">
          {page > 1 ? <Link className="text-indigo-600" href={`/admin/audit?page=${page - 1}${action ? `&action=${action}` : ""}`}>← Newer</Link> : <span />}
          {page * PAGE < total && <Link className="text-indigo-600" href={`/admin/audit?page=${page + 1}${action ? `&action=${action}` : ""}`}>Older →</Link>}
        </div>
      </Card>
    </>
  );
}
