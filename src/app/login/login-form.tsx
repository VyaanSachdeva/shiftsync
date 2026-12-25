"use client";
import { startTransition, useActionState } from "react";
import { loginAction } from "@/app/actions/auth";
import { btn, input, label } from "@/components/ui";

export function LoginForm({ next }: { next?: string }) {
  const [state, action, pending] = useActionState(loginAction, null);
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        // Submit manually so a failed attempt doesn't clear the email field.
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => action(data));
      }}
    >
      <input type="hidden" name="next" value={next ?? ""} />
      <div>
        <label htmlFor="email" className={label}>Work email</label>
        <input id="email" name="email" type="email" autoComplete="username" required className={input} placeholder="you@company.com" />
      </div>
      <div>
        <label htmlFor="password" className={label}>Password</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required className={input} />
      </div>
      {state && !state.ok && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{state.message}</p>}
      <button type="submit" className={`${btn.primary} w-full`} disabled={pending}>{pending ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}
