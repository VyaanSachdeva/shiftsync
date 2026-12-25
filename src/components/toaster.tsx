"use client";
/**
 * Success toasts. They live in the app layout, so a confirmation stays on
 * screen even when the form that triggered it disappears (e.g. "Approve"
 * removes the request from the pending list).
 */
import { useEffect, useState } from "react";
import type { ActionResult } from "@/server/services/core";

const EVENT = "shiftsync:toast";

export function showToast(result: ActionResult) {
  window.dispatchEvent(new CustomEvent<ActionResult>(EVENT, { detail: result }));
}

type Item = ActionResult & { id: number };

export function Toaster() {
  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => {
    let n = 0;
    const onToast = (e: Event) => {
      const item = { ...(e as CustomEvent<ActionResult>).detail, id: ++n };
      setItems((list) => [...list.slice(-2), item]);
      setTimeout(() => setItems((list) => list.filter((i) => i.id !== item.id)), 8000);
    };
    window.addEventListener(EVENT, onToast);
    return () => window.removeEventListener(EVENT, onToast);
  }, []);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex flex-col items-center gap-2 px-4 lg:bottom-6 lg:items-end">
      {items.map((t) => (
        <div key={t.id} role="status" className="pointer-events-auto w-full max-w-md rounded-xl border border-emerald-200 bg-white px-4 py-3 text-sm shadow-lg">
          <div className="flex items-start justify-between gap-3">
            <p className="font-medium text-emerald-800">✔ {t.message}</p>
            <button className="text-slate-400 hover:text-slate-600" onClick={() => setItems((l) => l.filter((i) => i.id !== t.id))} aria-label="Dismiss">✕</button>
          </div>
          {t.violations && t.violations.length > 0 && (
            <ul className="mt-1 max-h-32 space-y-0.5 overflow-y-auto text-amber-700">
              {t.violations.slice(0, 6).map((v, i) => <li key={i}>⚠ {v.message}</li>)}
              {t.violations.length > 6 && <li>…and {t.violations.length - 6} more</li>}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}
