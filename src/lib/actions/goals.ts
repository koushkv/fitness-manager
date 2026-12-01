"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { goals, profiles, targets } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/dal";
import { M_PER_FT, M_PER_MI, parseDuration, toKg, type Units } from "@/lib/format";
import type { FormState } from "./activities";

async function unitsFor(userId: string): Promise<Units> {
  const p = await db.select({ u: profiles.units }).from(profiles).where(eq(profiles.userId, userId)).limit(1);
  return p[0]?.u === "imperial" ? "imperial" : "metric";
}

const goalSchema = z.object({
  sportGroup: z.enum(["all", "run", "ride", "foot", "swim", "strength", "other"]),
  metric: z.enum(["distance", "time", "elevation", "count"]),
  period: z.enum(["week", "month", "year"]),
  target: z.string().min(1),
});

export async function createGoal(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = goalSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: "Check the goal fields" };
  const units = await unitsFor(user.id);
  const { metric, target } = parsed.data;
  let value: number | null = null;
  if (metric === "time") {
    const hours = Number(target);
    value = Number.isFinite(hours) ? hours * 3600 : parseDuration(target);
  } else {
    const n = Number(target);
    if (!Number.isFinite(n)) value = null;
    else if (metric === "distance") value = units === "imperial" ? n * M_PER_MI : n * 1000;
    else if (metric === "elevation") value = units === "imperial" ? n * M_PER_FT : n;
    else value = Math.round(n);
  }
  if (!value || value <= 0) return { error: "Enter a positive target" };
  await db.insert(goals).values({ userId: user.id, ...parsed.data, target: value });
  revalidatePath("/", "layout");
  return { ok: "Goal added" };
}

export async function deleteGoal(fd: FormData) {
  const user = await requireUser();
  const id = String(fd.get("id") ?? "");
  if (!z.string().uuid().safeParse(id).success) return;
  await db.delete(goals).where(and(eq(goals.id, id), eq(goals.userId, user.id)));
  revalidatePath("/", "layout");
}

const targetSchema = z.object({
  kind: z.enum(["vo2max", "weight", "race", "strength", "fitness"]),
  value: z.string().min(1),
  exercise: z.string().trim().max(80).optional(),
  distanceM: z.coerce.number().positive().optional(),
  targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
});

export async function createTarget(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = targetSchema.safeParse({
    kind: fd.get("kind"),
    value: fd.get("value"),
    exercise: fd.get("exercise") || undefined,
    distanceM: fd.get("distanceM") || undefined,
    targetDate: fd.get("targetDate") || "",
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the target" };
  const units = await unitsFor(user.id);
  const d = parsed.data;
  let v: number | null;
  if (d.kind === "race") v = parseDuration(d.value);
  else {
    const n = Number(d.value.replace(",", "."));
    v = Number.isFinite(n) ? n : null;
    if (v !== null && (d.kind === "weight" || d.kind === "strength")) v = toKg(v, units);
  }
  if (!v || v <= 0) return { error: d.kind === "race" ? "Enter a time like 24:30 or 1:45:00" : "Enter a positive value" };
  if (d.kind === "race" && !d.distanceM) return { error: "Choose a race distance" };
  if (d.kind === "strength" && !d.exercise) return { error: "Choose an exercise" };
  // one target per kind (per exercise / distance) – replace the previous one
  const existing = await db.select().from(targets).where(and(eq(targets.userId, user.id), eq(targets.kind, d.kind)));
  for (const t of existing) {
    if ((d.kind === "strength" && t.exercise?.toLowerCase() !== d.exercise?.toLowerCase()) || (d.kind === "race" && t.distanceM !== d.distanceM)) continue;
    await db.delete(targets).where(eq(targets.id, t.id));
  }
  await db.insert(targets).values({
    userId: user.id,
    kind: d.kind,
    exercise: d.exercise ?? null,
    distanceM: d.distanceM ?? null,
    targetValue: v,
    targetDate: d.targetDate || null,
  });
  revalidatePath("/insights");
  return { ok: "Target saved" };
}

export async function deleteTarget(fd: FormData) {
  const user = await requireUser();
  const id = String(fd.get("id") ?? "");
  if (!z.string().uuid().safeParse(id).success) return;
  await db.delete(targets).where(and(eq(targets.id, id), eq(targets.userId, user.id)));
  revalidatePath("/insights");
}
