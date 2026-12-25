"use client";
import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import { input, label } from "@/components/ui";
import { requestSwapAction } from "@/app/actions/agent";

export type ShiftOption = { id: string; userId: string; label: string; weekStart: string };
export type Coworker = { id: string; name: string; team: string; sameTeam: boolean };

/** Swap request form; the coworker's shift list updates for the chosen person. */
export function SwapForm({ myShifts, coworkers, theirShifts }: { myShifts: ShiftOption[]; coworkers: Coworker[]; theirShifts: ShiftOption[] }) {
  const [type, setType] = useState<"DAY" | "WEEK">("DAY");
  const [from, setFrom] = useState(myShifts[0]?.id ?? "");
  const [to, setTo] = useState("");
  const week = myShifts.find((s) => s.id === from)?.weekStart;
  const options = theirShifts.filter((s) => s.userId === to && s.weekStart === week);

  return (
    <ActionForm action={requestSwapAction} submitLabel="Send swap request">
      <fieldset>
        <legend className={label}>Type of swap</legend>
        <div className="flex flex-col gap-2 text-sm sm:flex-row sm:gap-6">
          <label className="flex items-center gap-2"><input type="radio" name="type" value="DAY" checked={type === "DAY"} onChange={() => setType("DAY")} /> One shift (cover or exchange)</label>
          <label className="flex items-center gap-2"><input type="radio" name="type" value="WEEK" checked={type === "WEEK"} onChange={() => setType("WEEK")} /> Whole-week timing (UK ↔ Spanish)</label>
        </div>
      </fieldset>
      <div>
        <label className={label} htmlFor="fromAssignmentId">{type === "DAY" ? "Your shift" : "Week (pick any of your shifts that week)"}</label>
        <select id="fromAssignmentId" name="fromAssignmentId" className={input} value={from} onChange={(e) => setFrom(e.target.value)} required>
          {myShifts.length === 0 && <option value="">No upcoming shifts</option>}
          {myShifts.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </div>
      <div>
        <label className={label} htmlFor="toUserId">Coworker</label>
        <select id="toUserId" name="toUserId" className={input} value={to} onChange={(e) => setTo(e.target.value)} required>
          <option value="">Choose…</option>
          <optgroup label="Your team">
            {coworkers.filter((c) => c.sameTeam).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </optgroup>
          <optgroup label="Other team (swaps not allowed)">
            {coworkers.filter((c) => !c.sameTeam).map((c) => <option key={c.id} value={c.id}>{c.name} · {c.team}</option>)}
          </optgroup>
        </select>
      </div>
      {type === "DAY" && (
        <div>
          <label className={label} htmlFor="toAssignmentId">Their shift in exchange (optional)</label>
          <select id="toAssignmentId" name="toAssignmentId" className={input} defaultValue="">
            <option value="">None — they simply cover my shift</option>
            {options.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </div>
      )}
      <div>
        <label className={label} htmlFor="reason">Reason (optional)</label>
        <input id="reason" name="reason" className={input} maxLength={300} placeholder="e.g. family function on Saturday" />
      </div>
      <p className="text-xs text-slate-500">
        Rules: swaps only within your team; everyone keeps one timing all week, works every weekday and at least 40h.
        The coworker must accept, then an admin approves.
      </p>
    </ActionForm>
  );
}
