"use client";

import { useActionState, useState } from "react";
import { createTarget } from "@/lib/actions/goals";
import type { FormState } from "@/lib/actions/activities";
import { Button, FormMessage, Input, Select } from "@/components/ui";

const RACES = [
  { m: 5000, label: "5K" },
  { m: 10000, label: "10K" },
  { m: 21097.5, label: "Half marathon" },
  { m: 42195, label: "Marathon" },
  { m: 1609.344, label: "1 mile" },
];

export function TargetForm({ units, exercises }: { units: "metric" | "imperial"; exercises: string[] }) {
  const [state, action, pending] = useActionState<FormState, FormData>(createTarget, undefined);
  const [kind, setKind] = useState("vo2max");
  const w = units === "imperial" ? "lb" : "kg";
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <label className="text-xs">
        <span className="mb-1 block text-muted">Target</span>
        <Select name="kind" value={kind} onChange={(e) => setKind(e.target.value)} className="h-9 py-1">
          <option value="vo2max">VO2max</option>
          <option value="race">Race time</option>
          <option value="fitness">Fitness (CTL)</option>
          <option value="weight">Body weight</option>
          <option value="strength">Lift (1RM)</option>
        </Select>
      </label>
      {kind === "race" ? (
        <label className="text-xs">
          <span className="mb-1 block text-muted">Distance</span>
          <Select name="distanceM" defaultValue="10000" className="h-9 py-1">
            {RACES.map((r) => (
              <option key={r.m} value={r.m}>
                {r.label}
              </option>
            ))}
          </Select>
        </label>
      ) : null}
      {kind === "strength" ? (
        <label className="text-xs">
          <span className="mb-1 block text-muted">Exercise</span>
          <Input name="exercise" list="target-exercises" required className="h-9 w-44 py-1" />
          <datalist id="target-exercises">
            {exercises.map((e) => (
              <option key={e} value={e} />
            ))}
          </datalist>
        </label>
      ) : null}
      <label className="text-xs">
        <span className="mb-1 block text-muted">
          {kind === "race" ? "Goal time (h:mm:ss)" : kind === "weight" || kind === "strength" ? `Value (${w})` : kind === "vo2max" ? "ml/kg/min" : "CTL"}
        </span>
        <Input name="value" required className="h-9 w-28 py-1" placeholder={kind === "race" ? "45:00" : ""} />
      </label>
      <label className="text-xs">
        <span className="mb-1 block text-muted">{kind === "race" ? "Race date" : "By date (optional)"}</span>
        <Input name="targetDate" type="date" required={kind === "race"} className="h-9 py-1" />
      </label>
      <Button type="submit" disabled={pending}>
        Save target
      </Button>
      <FormMessage state={state} />
    </form>
  );
}
