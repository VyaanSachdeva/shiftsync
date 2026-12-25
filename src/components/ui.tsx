/**
 * Small presentational building blocks (server-component safe).
 * Kept deliberately simple so non-technical staff get a calm, readable UI.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import type { AttendanceStatus, ShiftPattern } from "@/lib/domain/types";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export const btn = {
  primary: "inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600",
  secondary: "inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50",
  danger: "inline-flex items-center justify-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-rose-700 disabled:opacity-50",
  success: "inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50",
  small: "!px-2.5 !py-1 !text-xs",
};

export const input =
  "block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20";
export const label = "block text-sm font-medium text-slate-700 mb-1";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, children, className, actions }: { title?: ReactNode; children: ReactNode; className?: string; actions?: ReactNode }) {
  return (
    <section className={cx("rounded-xl border border-slate-200 bg-white shadow-sm", className)}>
      {title && (
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-800">{title}</h2>
          {actions}
        </div>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Stat({ label, value, tone = "slate", hint }: { label: string; value: ReactNode; tone?: "slate" | "green" | "amber" | "red" | "indigo"; hint?: string }) {
  const tones = { slate: "text-slate-900", green: "text-emerald-600", amber: "text-amber-600", red: "text-rose-600", indigo: "text-indigo-600" };
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className={cx("mt-1 text-2xl font-semibold", tones[tone])}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-slate-400">{hint}</div>}
    </div>
  );
}

const badgeTones = {
  slate: "bg-slate-100 text-slate-700 ring-slate-200",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  amber: "bg-amber-50 text-amber-800 ring-amber-200",
  red: "bg-rose-50 text-rose-700 ring-rose-200",
  blue: "bg-sky-50 text-sky-700 ring-sky-200",
  indigo: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  violet: "bg-violet-50 text-violet-700 ring-violet-200",
};
export type Tone = keyof typeof badgeTones;

export function Badge({ children, tone = "slate", title }: { children: ReactNode; tone?: Tone; title?: string }) {
  return (
    <span title={title} className={cx("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap", badgeTones[tone])}>
      {children}
    </span>
  );
}

export const STATUS_META: Record<AttendanceStatus, { label: string; tone: Tone }> = {
  PRESENT: { label: "Present", tone: "green" },
  LATE: { label: "Late", tone: "amber" },
  EARLY_LEAVE: { label: "Early leave", tone: "amber" },
  ABSENT: { label: "Absent", tone: "red" },
  ON_LEAVE: { label: "On leave", tone: "blue" },
  PENDING: { label: "Pending", tone: "slate" },
};

export function StatusBadge({ status }: { status: AttendanceStatus | null | undefined }) {
  if (!status) return <Badge>No data</Badge>;
  const m = STATUS_META[status];
  return <Badge tone={m.tone}>{m.label}</Badge>;
}

/** Colour per timing pattern, used across roster views. */
export function shiftTone(pattern: ShiftPattern, isNight = false): string {
  if (isNight) return "bg-violet-100 text-violet-800 border-violet-200";
  return {
    MORNING: "bg-amber-100 text-amber-900 border-amber-200",
    UK_IST: "bg-sky-100 text-sky-900 border-sky-200",
    SPANISH_IST: "bg-emerald-100 text-emerald-900 border-emerald-200",
  }[pattern];
}

export function shiftCode(pattern: ShiftPattern, isNight = false): string {
  if (isNight) return "NT";
  return { MORNING: "AM", UK_IST: "UK", SPANISH_IST: "ES" }[pattern];
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
      <p className="font-medium text-slate-700">{title}</p>
      {children && <div className="mt-1 text-sm text-slate-500">{children}</div>}
    </div>
  );
}

export function Table({ children }: { children: ReactNode }) {
  return (
    <div className="-mx-4 overflow-x-auto">
      <table className="min-w-full divide-y divide-slate-200 text-sm">{children}</table>
    </div>
  );
}
export const th = "px-4 py-2 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 whitespace-nowrap";
export const td = "px-4 py-2 text-slate-700 align-top";

export function TabLinks({ tabs, active }: { tabs: { href: string; label: string; key: string }[]; active: string }) {
  return (
    <div className="mb-4 flex gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1 text-sm">
      {tabs.map((t) => (
        <Link key={t.key} href={t.href} className={cx("whitespace-nowrap rounded-md px-3 py-1.5 font-medium", t.key === active ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900")}>
          {t.label}
        </Link>
      ))}
    </div>
  );
}
