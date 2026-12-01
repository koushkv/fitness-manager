"use client";

import { useActionState, useState } from "react";
import { createGoal } from "@/lib/actions/goals";
import type { FormState } from "@/lib/actions/activities";
import { Button, FormMessage, Input, Select } from "@/components/ui";
import { SPORT_GROUPS } from "@/lib/analysis/sports";

export function GoalForm({ units }: { units: "metric" | "imperial" }) {
  const [state, action, pending] = useActionState<FormState, FormData>(createGoal, undefined);
  const [metric, setMetric] = useState("distance");
  const unit =
    metric === "distance" ? (units === "imperial" ? "mi" : "km") : metric === "time" ? "hours" : metric === "elevation" ? (units === "imperial" ? "ft" : "m") : "activities";
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <label className="text-xs">
        <span className="mb-1 block text-muted">Sport</span>
        <Select name="sportGroup" defaultValue="run" className="h-9 py-1">
          <option value="all">All sports</option>
          {SPORT_GROUPS.map((g) => (
            <option key={g.key} value={g.key}>
              {g.label}
            </option>
          ))}
        </Select>
      </label>
      <label className="text-xs">
        <span className="mb-1 block text-muted">Measure</span>
        <Select name="metric" value={metric} onChange={(e) => setMetric(e.target.value)} className="h-9 py-1">
          <option value="distance">Distance</option>
          <option value="time">Time</option>
          <option value="elevation">Elevation</option>
          <option value="count">Number of activities</option>
        </Select>
      </label>
      <label className="text-xs">
        <span className="mb-1 block text-muted">Period</span>
        <Select name="period" defaultValue="week" className="h-9 py-1">
          <option value="week">Weekly</option>
          <option value="month">Monthly</option>
          <option value="year">Yearly</option>
        </Select>
      </label>
      <label className="text-xs">
        <span className="mb-1 block text-muted">Target ({unit})</span>
        <Input name="target" inputMode="decimal" required className="h-9 w-28 py-1" />
      </label>
      <Button type="submit" disabled={pending}>
        Add goal
      </Button>
      <FormMessage state={state} />
    </form>
  );
}
