"use client";

import { useActionState, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { Pencil, Trash2, X } from "lucide-react";
import { updateActivity, deleteActivity, type FormState } from "@/lib/actions/activities";
import { createSegment } from "@/lib/actions/segments";
import { Button, Field, FormMessage, Input, Select, Textarea } from "@/components/ui";
import { SportSelect } from "@/components/ui/SportSelect";
import { distanceUnit, distanceValue, formatDuration, type Units } from "@/lib/format";

const RouteMap = dynamic(() => import("@/components/map/RouteMap").then((m) => m.RouteMap), { ssr: false });

export interface EditableActivity {
  id: string;
  name: string;
  sport: string;
  description: string | null;
  privateNotes: string | null;
  workoutType: string | null;
  gearId: string | null;
  rpe: number | null;
  trainer: boolean;
}

export function EditActivityButton({
  activity,
  gearOptions,
}: {
  activity: EditableActivity;
  gearOptions: { id: string; name: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<FormState, FormData>(updateActivity, undefined);
  const [sport, setSport] = useState(activity.sport);
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        <Pencil className="h-3.5 w-3.5" /> Edit
      </Button>
      {open ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-16" role="dialog" aria-modal="true">
          <div className="w-full max-w-2xl rounded-lg bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <h2 className="font-semibold">Edit activity</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="rounded p-1 hover:bg-canvas">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form action={action} className="space-y-4 p-4">
              <input type="hidden" name="id" value={activity.id} />
              <Field label="Title" htmlFor="ea-name">
                <Input id="ea-name" name="name" defaultValue={activity.name} required maxLength={200} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Sport" hint="Changing the sport recomputes the analysis">
                  <SportSelect name="sport" value={sport} onChange={setSport} />
                </Field>
                <Field label="Workout type" htmlFor="ea-wt">
                  <Select id="ea-wt" name="workoutType" defaultValue={activity.workoutType ?? ""}>
                    <option value="">Default</option>
                    <option value="race">Race</option>
                    <option value="long">Long</option>
                    <option value="workout">Workout</option>
                    <option value="easy">Easy</option>
                  </Select>
                </Field>
                <Field label="Perceived effort (1–10)" htmlFor="ea-rpe">
                  <Select id="ea-rpe" name="rpe" defaultValue={activity.rpe ? String(activity.rpe) : ""}>
                    <option value="">–</option>
                    {Array.from({ length: 10 }, (_, i) => (
                      <option key={i} value={i + 1}>
                        {i + 1}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Gear" htmlFor="ea-gear">
                  <Select id="ea-gear" name="gearId" defaultValue={activity.gearId ?? ""}>
                    <option value="">None</option>
                    {gearOptions.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="trainer" defaultChecked={activity.trainer} /> Indoor / trainer
              </label>
              <Field label="Description" htmlFor="ea-desc">
                <Textarea id="ea-desc" name="description" defaultValue={activity.description ?? ""} maxLength={5000} />
              </Field>
              <Field label="Private notes" htmlFor="ea-notes" hint="How you felt, conditions, nutrition…">
                <Textarea id="ea-notes" name="privateNotes" defaultValue={activity.privateNotes ?? ""} maxLength={5000} />
              </Field>
              <FormMessage state={state} />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                  Close
                </Button>
                <Button type="submit" disabled={pending}>
                  {pending ? "Saving…" : "Save"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}

export function DeleteActivityButton({ id }: { id: string }) {
  return (
    <form
      action={deleteActivity}
      onSubmit={(e) => {
        if (!confirm("Delete this activity permanently? This cannot be undone.")) e.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={id} />
      <Button type="submit" variant="danger" size="sm">
        <Trash2 className="h-3.5 w-3.5" /> Delete
      </Button>
    </form>
  );
}

/** Pick a section of the track (by distance) and save it as a personal segment. */
export function SegmentCreator({
  activityId,
  t,
  d,
  lat,
  lng,
  route,
  units,
}: {
  activityId: string;
  t: number[];
  d: (number | null)[];
  lat: (number | null)[];
  lng: (number | null)[];
  route: [number, number][];
  units: Units;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(createSegment, undefined);
  const last = t.length - 1;
  const [a, setA] = useState(Math.round(last * 0.25));
  const [b, setB] = useState(Math.round(last * 0.5));
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const highlight = useMemo(() => {
    const pts: [number, number][] = [];
    for (let i = lo; i <= hi; i++) if (lat[i] != null && lng[i] != null) pts.push([lat[i]!, lng[i]!]);
    return pts;
  }, [lo, hi, lat, lng]);
  const dist = (d[hi] ?? 0) - (d[lo] ?? 0);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="activityId" value={activityId} />
      <input type="hidden" name="startS" value={t[lo]} />
      <input type="hidden" name="endS" value={t[hi]} />
      <RouteMap route={route} highlight={highlight} className="h-64" />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={`Start: ${distanceValue(d[lo] ?? 0, units).toFixed(2)} ${distanceUnit(units)}`}>
          <input type="range" min={0} max={last} value={a} onChange={(e) => setA(Number(e.target.value))} className="w-full accent-brand-600" />
        </Field>
        <Field label={`End: ${distanceValue(d[hi] ?? 0, units).toFixed(2)} ${distanceUnit(units)}`}>
          <input type="range" min={0} max={last} value={b} onChange={(e) => setB(Number(e.target.value))} className="w-full accent-brand-600" />
        </Field>
      </div>
      <p className="text-xs text-muted">
        Selected {distanceValue(dist, units).toFixed(2)} {distanceUnit(units)} · {formatDuration(t[hi] - t[lo])} in this activity.
        Every past and future activity that covers this section is timed automatically.
      </p>
      <div className="flex flex-wrap gap-2">
        <Input name="name" placeholder="Segment name, e.g. Park hill climb" required maxLength={120} className="sm:max-w-xs" />
        <Button type="submit" disabled={pending}>
          {pending ? "Creating…" : "Create segment"}
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
