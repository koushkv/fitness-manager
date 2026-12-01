"use client";

import { useActionState } from "react";
import { saveGear } from "@/lib/actions/gear";
import type { FormState } from "@/lib/actions/activities";
import { Button, FormMessage, Input, Select } from "@/components/ui";

export function GearForm({ units }: { units: "metric" | "imperial" }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveGear, undefined);
  const u = units === "imperial" ? "mi" : "km";
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <label className="text-xs">
        <span className="mb-1 block text-muted">Name</span>
        <Input name="name" required maxLength={80} className="h-9 w-48 py-1" placeholder="e.g. Pegasus 41" />
      </label>
      <label className="text-xs">
        <span className="mb-1 block text-muted">Type</span>
        <Select name="kind" className="h-9 py-1">
          <option value="shoes">Shoes</option>
          <option value="bike">Bike</option>
          <option value="other">Other</option>
        </Select>
      </label>
      <label className="text-xs">
        <span className="mb-1 block text-muted">Brand</span>
        <Input name="brand" maxLength={80} className="h-9 w-32 py-1" />
      </label>
      <label className="text-xs">
        <span className="mb-1 block text-muted">Already used ({u})</span>
        <Input name="initial" inputMode="decimal" defaultValue="0" className="h-9 w-24 py-1" />
      </label>
      <label className="text-xs">
        <span className="mb-1 block text-muted">Remind at ({u})</span>
        <Input name="retireAt" inputMode="decimal" placeholder={units === "imperial" ? "450" : "700"} className="h-9 w-24 py-1" />
      </label>
      <label className="text-xs">
        <span className="mb-1 block text-muted">Default for</span>
        <Select name="isDefaultFor" className="h-9 py-1">
          <option value="">None</option>
          <option value="run">Runs</option>
          <option value="ride">Rides</option>
          <option value="foot">Walks & hikes</option>
        </Select>
      </label>
      <Button type="submit" disabled={pending}>
        Add gear
      </Button>
      <FormMessage state={state} />
    </form>
  );
}
