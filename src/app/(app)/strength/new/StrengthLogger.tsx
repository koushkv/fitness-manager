"use client";

import { useActionState, useEffect, useState } from "react";
import { Plus, Trash2, Copy } from "lucide-react";
import { createStrengthSession } from "@/lib/actions/activities";
import type { FormState } from "@/lib/actions/activities";
import { EXERCISES } from "@/lib/analysis/strength";
import { Button, Field, FormMessage, Input, Select, Textarea } from "@/components/ui";

type SetRow = { exercise: string; reps: string; weight: string; rpe: string; warmup: boolean };

export function StrengthLogger({ today, units, recentExercises }: { today: string; units: "metric" | "imperial"; recentExercises: string[] }) {
  const [state, action, pending] = useActionState<FormState, FormData>(createStrengthSession, undefined);
  const [rows, setRows] = useState<SetRow[]>([{ exercise: recentExercises[0] ?? "Back Squat", reps: "5", weight: "", rpe: "", warmup: false }]);
  const [meta, setMeta] = useState({ name: "", date: today, time: "18:00", duration: "1:00:00", sessionRpe: "", avgHr: "", notes: "" });
  useEffect(() => {
    const d = new Date();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser clock
    setMeta((m) => ({ ...m, time: `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` }));
  }, []);
  const names = [...new Set([...recentExercises, ...EXERCISES.map((e) => e.name)])];
  const payload = JSON.stringify({
    name: meta.name || undefined,
    date: meta.date,
    time: meta.time,
    duration: meta.duration,
    sessionRpe: meta.sessionRpe ? Number(meta.sessionRpe) : null,
    avgHr: meta.avgHr ? Number(meta.avgHr) : null,
    notes: meta.notes || undefined,
    sets: rows
      .filter((r) => r.exercise.trim() && r.reps)
      .map((r) => ({
        exercise: r.exercise.trim(),
        reps: Number(r.reps),
        weight: r.weight ? Number(r.weight.replace(",", ".")) : 0,
        rpe: r.rpe ? Number(r.rpe) : null,
        warmup: r.warmup,
      })),
  });
  const update = (i: number, patch: Partial<SetRow>) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="payload" value={payload} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Title" htmlFor="st-name">
          <Input id="st-name" value={meta.name} onChange={(e) => setMeta({ ...meta, name: e.target.value })} placeholder="e.g. Lower body" />
        </Field>
        <Field label="Date" htmlFor="st-date">
          <Input id="st-date" type="date" value={meta.date} max={today} onChange={(e) => setMeta({ ...meta, date: e.target.value })} required />
        </Field>
        <Field label="Start time" htmlFor="st-time">
          <Input id="st-time" type="time" value={meta.time} onChange={(e) => setMeta({ ...meta, time: e.target.value })} required />
        </Field>
        <Field label="Duration" htmlFor="st-dur" hint="h:mm:ss">
          <Input id="st-dur" value={meta.duration} onChange={(e) => setMeta({ ...meta, duration: e.target.value })} required />
        </Field>
        <Field label="Session effort (1–10)" htmlFor="st-rpe" hint="Used for training load">
          <Select id="st-rpe" value={meta.sessionRpe} onChange={(e) => setMeta({ ...meta, sessionRpe: e.target.value })}>
            <option value="">–</option>
            {Array.from({ length: 10 }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Average heart rate" htmlFor="st-hr" hint="optional">
          <Input id="st-hr" inputMode="numeric" value={meta.avgHr} onChange={(e) => setMeta({ ...meta, avgHr: e.target.value })} />
        </Field>
      </div>

      <div className="overflow-x-auto rounded-lg border border-line">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-canvas text-left text-xs text-muted">
            <tr>
              <th className="px-3 py-2 font-medium">#</th>
              <th className="px-2 py-2 font-medium">Exercise</th>
              <th className="px-2 py-2 font-medium">Reps</th>
              <th className="px-2 py-2 font-medium">Weight ({units === "imperial" ? "lb" : "kg"})</th>
              <th className="px-2 py-2 font-medium">RPE</th>
              <th className="px-2 py-2 font-medium">Warm-up</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t border-line">
                <td className="px-3 py-1.5 text-muted">{i + 1}</td>
                <td className="px-2 py-1.5">
                  <Input list="exercise-list" value={r.exercise} onChange={(e) => update(i, { exercise: e.target.value })} className="h-8 py-1" />
                </td>
                <td className="px-2 py-1.5">
                  <Input inputMode="numeric" value={r.reps} onChange={(e) => update(i, { reps: e.target.value.replace(/\D/g, "") })} className="h-8 w-16 py-1" />
                </td>
                <td className="px-2 py-1.5">
                  <Input inputMode="decimal" value={r.weight} onChange={(e) => update(i, { weight: e.target.value })} placeholder="0 = bodyweight" className="h-8 w-28 py-1" />
                </td>
                <td className="px-2 py-1.5">
                  <Input inputMode="decimal" value={r.rpe} onChange={(e) => update(i, { rpe: e.target.value })} className="h-8 w-14 py-1" />
                </td>
                <td className="px-2 py-1.5 text-center">
                  <input type="checkbox" checked={r.warmup} onChange={(e) => update(i, { warmup: e.target.checked })} aria-label="Warm-up set" />
                </td>
                <td className="whitespace-nowrap px-2 py-1.5 text-right">
                  <button type="button" className="rounded p-1 text-muted hover:bg-canvas" aria-label="Duplicate set" onClick={() => setRows((rs) => [...rs.slice(0, i + 1), { ...r }, ...rs.slice(i + 1)])}>
                    <Copy className="h-4 w-4" />
                  </button>
                  <button type="button" className="rounded p-1 text-muted hover:bg-canvas hover:text-red-600" aria-label="Remove set" onClick={() => setRows((rs) => rs.filter((_, k) => k !== i))}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <datalist id="exercise-list">
          {names.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        <div className="border-t border-line p-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setRows((rs) => [...rs, { ...(rs[rs.length - 1] ?? { exercise: "", reps: "", weight: "", rpe: "", warmup: false }), warmup: false }])}
          >
            <Plus className="h-4 w-4" /> Add set
          </Button>
        </div>
      </div>
      <Field label="Notes" htmlFor="st-notes">
        <Textarea id="st-notes" value={meta.notes} onChange={(e) => setMeta({ ...meta, notes: e.target.value })} />
      </Field>
      <FormMessage state={state} />
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save workout"}
      </Button>
    </form>
  );
}
