"use client";
/**
 * Wraps a Server Action in a <form> and shows its ActionResult (success
 * message, or the rule engine's human-readable reasons).
 */
import { useRef, useState, useTransition, type ReactNode } from "react";
import { showToast } from "./toaster";
import type { ActionResult } from "@/server/services/core";
import { btn, cx } from "./ui";

type Action = (prev: ActionResult | null, formData: FormData) => Promise<ActionResult>;

export function ResultBox({ result }: { result: ActionResult | null }) {
  if (!result) return null;
  return (
    <div
      role={result.ok ? "status" : "alert"}
      className={cx("mt-3 rounded-lg border px-3 py-2 text-sm", result.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800")}
    >
      <p className="font-medium">{result.message}</p>
      {result.violations && result.violations.length > 0 && (
        <ul className="mt-1 space-y-0.5">
          {result.violations.map((v, i) => (
            <li key={i} className={v.severity === "error" ? "text-rose-700" : "text-amber-700"}>
              {v.severity === "error" ? "✖" : "⚠"} {v.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ActionForm({
  action,
  children,
  submitLabel,
  submitClass = btn.primary,
  className,
  inline = false,
  confirm,
}: {
  action: Action;
  children?: ReactNode;
  submitLabel: string;
  submitClass?: string;
  className?: string;
  inline?: boolean;
  confirm?: string;
}) {
  const [state, setState] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  // We call the Server Action directly instead of <form action>, because
  // React resets such forms after every submission — that would wipe the
  // user's input when the rule engine rejects it. Failures are shown inline
  // next to the form; successes as a toast (the form itself may disappear,
  // e.g. an approved request leaves the pending list).
  function submit(data: FormData) {
    startTransition(async () => {
      const result = await action(null, data);
      if (result.ok) {
        formRef.current?.reset();
        setState(null);
        showToast(result);
      } else {
        setState(result);
      }
    });
  }

  return (
    <div className={className}>
      <form
        ref={formRef}
        className={inline ? "flex flex-wrap items-end gap-2" : "space-y-3"}
        onSubmit={(e) => {
          e.preventDefault();
          if (confirm && !window.confirm(confirm)) return;
          submit(new FormData(e.currentTarget));
        }}
      >
        {children}
        <button type="submit" className={submitClass} disabled={pending}>
          {pending ? "Working…" : submitLabel}
        </button>
      </form>
      <ResultBox result={state} />
    </div>
  );
}
