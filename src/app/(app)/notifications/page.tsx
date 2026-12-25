import type { Metadata } from "next";
import Link from "next/link";
import { btn, Card, cx, EmptyState, PageHeader } from "@/components/ui";
import { requireUser } from "@/server/auth/dal";
import { prisma } from "@/server/db";
import { markNotificationsReadAction } from "@/app/actions/agent";
import { formatDateTime } from "@/lib/domain/time";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const user = await requireUser();
  const items = await prisma.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 100 });
  const unread = items.some((n) => !n.readAt);
  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle="The same messages are also sent to your email."
        actions={unread ? <form action={markNotificationsReadAction}><button className={btn.secondary} type="submit">Mark all as read</button></form> : undefined}
      />
      <Card>
        {items.length === 0 ? <EmptyState title="Nothing here yet." /> : (
          <ul className="divide-y divide-slate-100">
            {items.map((n) => (
              <li key={n.id} className={cx("py-3", !n.readAt && "font-medium")}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm text-slate-900">{!n.readAt && <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-indigo-600" aria-label="unread" />}{n.title}</div>
                    <div className="mt-0.5 text-sm font-normal text-slate-600">{n.body}</div>
                    {n.link && <Link href={n.link} className="text-sm font-normal text-indigo-600 hover:underline">Open</Link>}
                  </div>
                  <div className="whitespace-nowrap text-xs font-normal text-slate-400">{formatDateTime(n.createdAt)}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
