"use client";

import { useActionState, useEffect, useState } from "react";
import { createManualActivity, type FormState } from "@/lib/actions/activities";
import { Button, Field, FormMessage, Input, Select, Textarea } from "@/components/ui";
import { SportSelect } from "@/components/ui/SportSelect";
import { distanceUnit, elevationUnit, type Units } from "@/lib/format";

export function ManualEntry({ units, today }: { units: Units; today: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(createManualActivity, undefined);
  const [sport, setSport] = useState("run");
  const [time, setTime] = useState("07:00");
  useEffect(() => {
    const d = new Date();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser clock
    setTime(`${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`);
  }, []);
  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Sport">
          <SportSelect name="sport" value={sport} onChange={setSport} />
        </Field>
        <Field label="Date" htmlFor="date">
          <Input id="date" name="date" type="date" required defaultValue={today} max={today} />
        </Field>
        <Field label="Start time" htmlFor="time">
          <Input id="time" name="time" type="time" required value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
        <Field label="Duration" htmlFor="duration" hint="h:mm:ss or mm:ss">
          <Input id="duration" name="duration" required placeholder="0:45:00" />
        </Field>
        <Field label={`Distance (${distanceUnit(units)})`} htmlFor="distance">
          <Input id="distance" name="distance" inputMode="decimal" placeholder="optional" />
        </Field>
        <Field label={`Elevation gain (${elevationUnit(units)})`} htmlFor="elevation">
          <Input id="elevation" name="elevation" inputMode="decimal" placeholder="optional" />
        </Field>
        <Field label="Average heart rate" htmlFor="avgHr">
          <Input id="avgHr" name="avgHr" inputMode="numeric" placeholder="bpm, optional" />
        </Field>
        <Field label="Max heart rate" htmlFor="maxHr">
          <Input id="maxHr" name="maxHr" inputMode="numeric" placeholder="bpm, optional" />
        </Field>
        <Field label="Calories" htmlFor="calories">
          <Input id="calories" name="calories" inputMode="numeric" placeholder="kcal, optional" />
        </Field>
        <Field label="Perceived effort (1–10)" htmlFor="rpe" hint="Used for training load when there is no heart rate">
          <Select id="rpe" name="rpe" defaultValue="">
            <option value="">–</option>
            {[
              "1 · Very easy",
              "2 · Easy",
              "3 · Moderate",
              "4 · Somewhat hard",
              "5 · Hard",
              "6 · Hard+",
              "7 · Very hard",
              "8 · Very hard+",
              "9 · Extremely hard",
              "10 · Max effort",
            ].map((l, i) => (
              <option key={i} value={i + 1}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Workout type" htmlFor="workoutType">
          <Select id="workoutType" name="workoutType" defaultValue="">
            <option value="">Default</option>
            <option value="race">Race</option>
            <option value="long">Long run / ride</option>
            <option value="workout">Workout</option>
            <option value="easy">Easy</option>
          </Select>
        </Field>
        <Field label="Title" htmlFor="name">
          <Input id="name" name="name" placeholder="optional" maxLength={200} />
        </Field>
      </div>
      <Field label="Description" htmlFor="description">
        <Textarea id="description" name="description" maxLength={5000} />
      </Field>
      <FormMessage state={state} />
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save activity"}
      </Button>
    </form>
  );
}
