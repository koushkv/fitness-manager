"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { activities, activityStreams, bestEfforts, gear, segmentEfforts, strengthSets } from "@/lib/db/schema";
import { requireUser, getProfile } from "@/lib/auth/dal";
import { ingestActivity, summaryColumns } from "@/lib/server/ingest";
import { summarize } from "@/lib/analysis/summarize";
import { sportSchema } from "@/lib/validation";
import { parseDuration, toKg, zonedTimeToUtc, M_PER_MI, M_PER_FT, type Units } from "@/lib/format";
import type { Sport } from "@/lib/analysis/sports";
import { matchSegmentsForActivity } from "@/lib/server/segments";

export type FormState = { error?: string | null; ok?: string | null } | undefined;

const optNum = (v: FormDataEntryValue | null) => {
  if (v === null || String(v).trim() === "") return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
};

const manualSchema = z.object({
  sport: sportSchema,
  name: z.string().trim().max(200).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date"),
  time: z.string().regex(/^\d{2}:\d{2}$/, "Choose a start time"),
  duration: z.string().min(1, "Enter a duration"),
  description: z.string().max(5000).optional(),
  workoutType: z.enum(["race", "long", "workout", "easy", ""]).optional(),
});

export async function createManualActivity(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const profile = await getProfile(user.id);
  const units = (profile.units === "imperial" ? "imperial" : "metric") as Units;
  const parsed = manualSchema.safeParse({
    sport: fd.get("sport"),
    name: fd.get("name") || undefined,
    date: fd.get("date"),
    time: fd.get("time"),
    duration: fd.get("duration"),
    description: fd.get("description") || undefined,
    workoutType: fd.get("workoutType") || undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form" };
  const d = parsed.data;
  const seconds = parseDuration(d.duration);
  if (!seconds || seconds <= 0 || seconds > 7 * 86400) return { error: "Enter the duration as h:mm:ss or mm:ss" };
  const distance = optNum(fd.get("distance"));
  const elevation = optNum(fd.get("elevation"));
  const avgHr = optNum(fd.get("avgHr"));
  const maxHr = optNum(fd.get("maxHr"));
  const calories = optNum(fd.get("calories"));
  const rpe = optNum(fd.get("rpe"));
  for (const [label, v] of [
    ["Distance", distance],
    ["Elevation", elevation],
    ["Average heart rate", avgHr],
    ["Max heart rate", maxHr],
    ["Calories", calories],
    ["Effort", rpe],
  ] as const) {
    if (Number.isNaN(v)) return { error: `${label} must be a number` };
  }
  if (avgHr !== null && (avgHr < 30 || avgHr > 250)) return { error: "Average heart rate looks wrong" };
  if (rpe !== null && (rpe < 1 || rpe > 10)) return { error: "Effort must be between 1 and 10" };
  const distanceM = distance ? (units === "imperial" ? distance * M_PER_MI : distance * 1000) : null;
  const elevationM = elevation ? (units === "imperial" ? elevation * M_PER_FT : elevation) : null;
  const start = zonedTimeToUtc(d.date, d.time, profile.timezone);

  const result = await ingestActivity(
    user.id,
    profile.timezone,
    {
      sport: d.sport as Sport,
      name: d.name ?? null,
      startTime: start.toISOString(),
      source: "manual",
      externalId: null,
      totals: {
        elapsedS: seconds,
        timerS: seconds,
        distanceM,
        ascentM: elevationM,
        calories,
        avgHr,
        maxHr,
      },
      streams: { t: [] },
    },
    { description: d.description, rpe: rpe ? Math.round(rpe) : null, workoutType: d.workoutType || null },
  );
  // A single average heart rate gives the classic (average-HR) Banister TRIMP.
  if (avgHr && !result.duplicateOf) {
    await db
      .update(activities)
      .set({ hrHistogram: [[Math.round(avgHr), seconds]] })
      .where(eq(activities.id, result.id));
  }
  if (result.duplicateOf) return { error: "An activity of this type already exists at that start time." };
  revalidatePath("/", "layout");
  redirect(`/activities/${result.id}`);
}

const updateSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1, "Name is required").max(200),
  sport: sportSchema,
  description: z.string().max(5000).optional(),
  privateNotes: z.string().max(5000).optional(),
  workoutType: z.enum(["race", "long", "workout", "easy", ""]).optional(),
  gearId: z.string().uuid().or(z.literal("")).optional(),
  trainer: z.boolean(),
});

export async function updateActivity(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = updateSchema.safeParse({
    id: fd.get("id"),
    name: fd.get("name"),
    sport: fd.get("sport"),
    description: fd.get("description") ?? undefined,
    privateNotes: fd.get("privateNotes") ?? undefined,
    workoutType: fd.get("workoutType") ?? undefined,
    gearId: fd.get("gearId") ?? undefined,
    trainer: fd.get("trainer") === "on",
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form" };
  const rpe = optNum(fd.get("rpe"));
  if (Number.isNaN(rpe) || (rpe !== null && (rpe < 1 || rpe > 10))) return { error: "Effort must be 1–10" };
  const p = parsed.data;
  const existing = (
    await db.select().from(activities).where(and(eq(activities.id, p.id), eq(activities.userId, user.id))).limit(1)
  )[0];
  if (!existing) return { error: "Activity not found" };
  if (p.gearId) {
    const g = await db.select({ id: gear.id }).from(gear).where(and(eq(gear.id, p.gearId), eq(gear.userId, user.id)));
    if (!g.length) return { error: "Unknown gear" };
  }
  const patch: Partial<typeof activities.$inferInsert> = {
    name: p.name,
    sport: p.sport,
    description: p.description || null,
    privateNotes: p.privateNotes || null,
    workoutType: p.workoutType || null,
    gearId: p.gearId || null,
    trainer: p.trainer,
    rpe: rpe ? Math.round(rpe) : null,
    updatedAt: new Date(),
  };
  // Changing sport changes which analyses apply (GAP, best efforts, power curve) – recompute from streams.
  if (p.sport !== existing.sport) {
    const s = (await db.select().from(activityStreams).where(eq(activityStreams.activityId, p.id)).limit(1))[0];
    if (s) {
      const { summary } = summarize({
        sport: p.sport as Sport,
        startTime: existing.startTime.toISOString(),
        source: existing.source as "gpx",
        streams: s.data,
        totals: {
          distanceM: existing.distanceM,
          ascentM: existing.elevationGainM,
          descentM: existing.elevationLossM,
          timerS: existing.movingS,
        },
        laps: existing.laps ?? undefined,
      });
      Object.assign(patch, summaryColumns(summary));
      await db.delete(bestEfforts).where(eq(bestEfforts.activityId, p.id));
      if (summary.bestEfforts.length) {
        await db.insert(bestEfforts).values(
          summary.bestEfforts.map((b) => ({
            userId: user.id,
            activityId: p.id,
            effortKey: b.key,
            distanceM: b.distanceM,
            elapsedS: b.elapsedS,
            startOffsetS: b.startOffsetS,
            achievedAt: existing.startTime,
          })),
        );
      }
      await db.delete(segmentEfforts).where(eq(segmentEfforts.activityId, p.id));
    }
  }
  await db.update(activities).set(patch).where(eq(activities.id, p.id));
  if (p.sport !== existing.sport) await matchSegmentsForActivity(user.id, p.id);
  revalidatePath("/", "layout");
  return { ok: "Saved" };
}

export async function deleteActivity(fd: FormData) {
  const user = await requireUser();
  const id = String(fd.get("id") ?? "");
  if (!z.string().uuid().safeParse(id).success) return;
  await db.delete(activities).where(and(eq(activities.id, id), eq(activities.userId, user.id)));
  revalidatePath("/", "layout");
  redirect("/activities");
}

// ---------- strength sessions ---------------------------------------------

const setSchema = z.object({
  exercise: z.string().trim().min(1).max(80),
  reps: z.number().int().min(1).max(200),
  weight: z.number().min(0).max(1000),
  rpe: z.number().min(1).max(10).nullable().optional(),
  warmup: z.boolean().optional(),
});

const strengthSchema = z.object({
  name: z.string().trim().max(200).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  duration: z.string().min(1),
  sessionRpe: z.number().int().min(1).max(10).nullable(),
  avgHr: z.number().min(30).max(250).nullable(),
  notes: z.string().max(5000).optional(),
  sets: z.array(setSchema).min(1, "Add at least one set").max(300),
});

export async function createStrengthSession(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const profile = await getProfile(user.id);
  const units = (profile.units === "imperial" ? "imperial" : "metric") as Units;
  let payload: unknown;
  try {
    payload = JSON.parse(String(fd.get("payload") ?? "{}"));
  } catch {
    return { error: "Invalid form data" };
  }
  const parsed = strengthSchema.safeParse(payload);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form" };
  const d = parsed.data;
  const seconds = parseDuration(d.duration);
  if (!seconds || seconds <= 0) return { error: "Enter the session duration (h:mm:ss or mm:ss)" };
  const start = zonedTimeToUtc(d.date, d.time, profile.timezone);
  const res = await ingestActivity(
    user.id,
    profile.timezone,
    {
      sport: "strength",
      name: d.name || null,
      startTime: start.toISOString(),
      source: "manual",
      totals: { elapsedS: seconds, timerS: seconds, avgHr: d.avgHr },
      streams: { t: [] },
    },
    { rpe: d.sessionRpe, description: d.notes },
  );
  if (res.duplicateOf) return { error: "An activity already exists at that start time." };
  if (d.avgHr) await db.update(activities).set({ hrHistogram: [[Math.round(d.avgHr), seconds]] }).where(eq(activities.id, res.id));
  await db.insert(strengthSets).values(
    d.sets.map((s, i) => ({
      userId: user.id,
      activityId: res.id,
      exercise: s.exercise,
      setIndex: i + 1,
      reps: s.reps,
      weightKg: toKg(s.weight, units),
      rpe: s.rpe ?? null,
      isWarmup: !!s.warmup,
      performedAt: start,
    })),
  );
  revalidatePath("/", "layout");
  redirect(`/activities/${res.id}`);
}
