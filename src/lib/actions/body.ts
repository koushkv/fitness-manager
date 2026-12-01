"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { bodyMetrics, profiles } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/dal";
import { toKg, type Units } from "@/lib/format";
import type { FormState } from "./activities";

const num = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim().replace(",", ".");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};

export async function saveBodyMetric(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const date = String(fd.get("date") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "Choose a date" };
  const p = await db.select({ u: profiles.units }).from(profiles).where(eq(profiles.userId, user.id)).limit(1);
  const units: Units = p[0]?.u === "imperial" ? "imperial" : "metric";
  const fields = {
    weight: num(fd.get("weight")),
    bodyFat: num(fd.get("bodyFat")),
    restingHr: num(fd.get("restingHr")),
    hrv: num(fd.get("hrv")),
    sleep: num(fd.get("sleep")),
    calories: num(fd.get("calories")),
  };
  for (const [k, v] of Object.entries(fields)) if (Number.isNaN(v)) return { error: `${k} must be a number` };
  const weightKg = fields.weight !== null ? toKg(fields.weight, units) : null;
  if (weightKg !== null && (weightKg < 20 || weightKg > 400)) return { error: "Weight looks wrong" };
  if (fields.bodyFat !== null && (fields.bodyFat < 2 || fields.bodyFat > 70)) return { error: "Body fat should be a percentage (2–70)" };
  if (fields.restingHr !== null && (fields.restingHr < 25 || fields.restingHr > 150)) return { error: "Resting HR looks wrong" };
  if (fields.hrv !== null && (fields.hrv < 1 || fields.hrv > 400)) return { error: "HRV looks wrong" };
  if (fields.sleep !== null && (fields.sleep < 0 || fields.sleep > 24)) return { error: "Sleep must be 0–24 hours" };
  if (fields.calories !== null && (fields.calories < 0 || fields.calories > 20000)) return { error: "Calories look wrong" };
  if (Object.values(fields).every((v) => v === null)) return { error: "Enter at least one value" };
  const values = {
    weightKg,
    bodyFatPct: fields.bodyFat,
    restingHr: fields.restingHr,
    hrvMs: fields.hrv,
    sleepHours: fields.sleep,
    caloriesIn: fields.calories,
  };
  const patch = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null));
  await db
    .insert(bodyMetrics)
    .values({ userId: user.id, date, ...values })
    .onConflictDoUpdate({ target: [bodyMetrics.userId, bodyMetrics.date], set: { ...patch, updatedAt: new Date() } });
  revalidatePath("/", "layout");
  return { ok: "Saved" };
}

export async function deleteBodyMetric(fd: FormData) {
  const user = await requireUser();
  const id = String(fd.get("id") ?? "");
  if (!z.string().uuid().safeParse(id).success) return;
  await db.delete(bodyMetrics).where(and(eq(bodyMetrics.id, id), eq(bodyMetrics.userId, user.id)));
  revalidatePath("/", "layout");
}
