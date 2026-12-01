"use client";

import { useActionState } from "react";
import { saveBodyMetric } from "@/lib/actions/body";
import type { FormState } from "@/lib/actions/activities";
import { Button, FormMessage, Input } from "@/components/ui";

export function BodyForm({ today, units }: { today: string; units: "metric" | "imperial" }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveBodyMetric, undefined);
  const field = (name: string, label: string, ph = "") => (
    <label className="text-xs">
      <span className="mb-1 block text-muted">{label}</span>
      <Input name={name} inputMode="decimal" placeholder={ph} className="h-9 w-28 py-1" />
    </label>
  );
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <label className="text-xs">
        <span className="mb-1 block text-muted">Date</span>
        <Input name="date" type="date" defaultValue={today} max={today} required className="h-9 py-1" />
      </label>
      {field("weight", `Weight (${units === "imperial" ? "lb" : "kg"})`)}
      {field("bodyFat", "Body fat %")}
      {field("restingHr", "Resting HR")}
      {field("hrv", "HRV (ms)")}
      {field("sleep", "Sleep (h)")}
      {field("calories", "Calories eaten")}
      <Button type="submit" disabled={pending}>
        Save
      </Button>
      <FormMessage state={state} />
    </form>
  );
}
