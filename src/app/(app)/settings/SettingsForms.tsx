"use client";

import { useActionState, useState } from "react";
import { changePassword, deleteAccount, deleteAllData, updateProfile } from "@/lib/actions/settings";
import type { FormState } from "@/lib/actions/activities";
import { Button, Field, FormMessage, Input, Select } from "@/components/ui";

export interface ProfileFormValues {
  name: string;
  birthDate: string;
  sex: string;
  height: string;
  weight: string;
  maxHr: string;
  restingHr: string;
  lthr: string;
  ftp: string;
  thresholdPace: string;
  hrZoneMethod: string;
  customZones: string[];
  units: string;
  timezone: string;
  weekStartsOn: string;
}

export interface Hints {
  maxHr?: string;
  restingHr?: string;
  lthr?: string;
  ftp?: string;
  thresholdPace?: string;
  weight?: string;
}

const TIMEZONES: string[] = (() => {
  try {
    return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
  } catch {
    return [];
  }
})();

export function ProfileForm({ values, hints }: { values: ProfileFormValues; hints: Hints }) {
  const [state, action, pending] = useActionState<FormState, FormData>(updateProfile, undefined);
  const [units, setUnits] = useState(values.units);
  const [method, setMethod] = useState(values.hrZoneMethod);
  const imperial = units === "imperial";
  return (
    <form action={action} className="space-y-6">
      <section>
        <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">Profile</h3>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Name" htmlFor="s-name">
            <Input id="s-name" name="name" defaultValue={values.name} required maxLength={80} />
          </Field>
          <Field label="Date of birth" htmlFor="s-bd" hint="Age-based formulas (max HR, calories, BMR)">
            <Input id="s-bd" name="birthDate" type="date" defaultValue={values.birthDate} />
          </Field>
          <Field label="Sex" htmlFor="s-sex" hint="Selects published male/female coefficients">
            <Select id="s-sex" name="sex" defaultValue={values.sex}>
              <option value="">Not set</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
            </Select>
          </Field>
          <Field label={`Height (${imperial ? "in" : "cm"})`} htmlFor="s-h">
            <Input id="s-h" name="height" inputMode="decimal" defaultValue={values.height} />
          </Field>
          <Field label={`Weight (${imperial ? "lb" : "kg"})`} htmlFor="s-w" hint={hints.weight ?? "Your latest logged weight overrides this"}>
            <Input id="s-w" name="weight" inputMode="decimal" defaultValue={values.weight} />
          </Field>
          <Field label="Units" htmlFor="s-u">
            <Select id="s-u" name="units" value={units} onChange={(e) => setUnits(e.target.value)}>
              <option value="metric">Metric (km, kg)</option>
              <option value="imperial">Imperial (mi, lb)</option>
            </Select>
          </Field>
          <Field label="Time zone" htmlFor="s-tz" hint="Used for days, weeks and calendars">
            {TIMEZONES.length ? (
              <Select id="s-tz" name="timezone" defaultValue={values.timezone}>
                {TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </Select>
            ) : (
              <Input id="s-tz" name="timezone" defaultValue={values.timezone} />
            )}
          </Field>
          <Field label="Week starts on" htmlFor="s-ws">
            <Select id="s-ws" name="weekStartsOn" defaultValue={values.weekStartsOn}>
              <option value="1">Monday</option>
              <option value="0">Sunday</option>
            </Select>
          </Field>
        </div>
      </section>
      <section>
        <h3 className="mb-1 text-sm font-semibold uppercase tracking-wide text-muted">Physiology</h3>
        <p className="mb-3 text-xs text-muted">
          Leave a field empty to let the app estimate it from your data (shown under each field). Measured values are always better: max HR
          from a hard all-out effort, resting HR on waking, LTHR and FTP from a 20–30 minute test.
        </p>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Max heart rate (bpm)" htmlFor="s-mhr" hint={hints.maxHr}>
            <Input id="s-mhr" name="maxHr" inputMode="numeric" defaultValue={values.maxHr} />
          </Field>
          <Field label="Resting heart rate (bpm)" htmlFor="s-rhr" hint={hints.restingHr}>
            <Input id="s-rhr" name="restingHr" inputMode="numeric" defaultValue={values.restingHr} />
          </Field>
          <Field label="Lactate threshold HR (bpm)" htmlFor="s-lthr" hint={hints.lthr}>
            <Input id="s-lthr" name="lthr" inputMode="numeric" defaultValue={values.lthr} />
          </Field>
          <Field label="Cycling FTP (W)" htmlFor="s-ftp" hint={hints.ftp}>
            <Input id="s-ftp" name="ftp" inputMode="numeric" defaultValue={values.ftp} />
          </Field>
          <Field label={`Running threshold pace (/${imperial ? "mi" : "km"})`} htmlFor="s-tp" hint={hints.thresholdPace}>
            <Input id="s-tp" name="thresholdPace" placeholder="4:30" defaultValue={values.thresholdPace} />
          </Field>
          <Field label="Heart-rate zone method" htmlFor="s-zm">
            <Select id="s-zm" name="hrZoneMethod" value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="max">% of max HR</option>
              <option value="hrr">% of heart-rate reserve (Karvonen)</option>
              <option value="lthr">% of LTHR (Friel)</option>
              <option value="custom">Custom</option>
            </Select>
          </Field>
        </div>
        {method === "custom" ? (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <Field key={i} label={`Zone ${i} upper limit`} htmlFor={`z${i}`}>
                <Input id={`z${i}`} name={`z${i}`} inputMode="numeric" defaultValue={values.customZones[i - 1] ?? ""} />
              </Field>
            ))}
          </div>
        ) : null}
      </section>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save settings"}
        </Button>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function PasswordForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(changePassword, undefined);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-3">
      <Field label="Current password" htmlFor="pw-c">
        <Input id="pw-c" name="current" type="password" autoComplete="current-password" required />
      </Field>
      <Field label="New password" htmlFor="pw-n">
        <Input id="pw-n" name="next" type="password" autoComplete="new-password" minLength={10} required />
      </Field>
      <Field label="Confirm new password" htmlFor="pw-cf">
        <Input id="pw-cf" name="confirm" type="password" autoComplete="new-password" minLength={10} required />
      </Field>
      <div className="flex items-center gap-3 sm:col-span-3">
        <Button type="submit" variant="secondary" disabled={pending}>
          Change password
        </Button>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function DangerZone() {
  const [s1, a1, p1] = useActionState<FormState, FormData>(deleteAllData, undefined);
  const [s2, a2, p2] = useActionState<FormState, FormData>(deleteAccount, undefined);
  return (
    <div className="space-y-5">
      <form action={a1} className="flex flex-wrap items-end gap-2">
        <Field label="Delete all training data (keeps your login). Type DELETE:" htmlFor="del1">
          <Input id="del1" name="confirm" className="w-40" autoComplete="off" />
        </Field>
        <Button type="submit" variant="danger" disabled={p1}>
          Delete data
        </Button>
        <FormMessage state={s1} />
      </form>
      <form action={a2} className="flex flex-wrap items-end gap-2">
        <Field label="Delete login and all data. Type DELETE:" htmlFor="del2">
          <Input id="del2" name="confirm" className="w-40" autoComplete="off" />
        </Field>
        <Field label="Password" htmlFor="del2pw">
          <Input id="del2pw" name="password" type="password" className="w-48" autoComplete="current-password" />
        </Field>
        <Button type="submit" variant="danger" disabled={p2}>
          Delete everything
        </Button>
        <FormMessage state={s2} />
      </form>
    </div>
  );
}
