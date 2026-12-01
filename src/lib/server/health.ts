import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { bodyMetrics, profiles } from "@/lib/db/schema";
import type { DailyHealth, HealthProfile } from "@/lib/parsers/healthTypes";

/**
 * Upsert daily health metrics. A value already stored for a day is only replaced
 * when the incoming value is present (imports never erase data with blanks).
 */
export async function upsertDailyHealth(userId: string, daily: DailyHealth[]) {
  for (let i = 0; i < daily.length; i += 500) {
    const chunk = daily.slice(i, i + 500);
    await db
      .insert(bodyMetrics)
      .values(
        chunk.map((d) => ({
          userId,
          date: d.date,
          weightKg: d.weightKg ?? null,
          bodyFatPct: d.bodyFatPct ?? null,
          restingHr: d.restingHr ?? null,
          hrvMs: d.hrvMs ?? null,
          sleepHours: d.sleepHours ?? null,
          caloriesIn: d.caloriesIn ?? null,
          vo2maxReported: d.vo2maxReported ?? null,
        })),
      )
      .onConflictDoUpdate({
        target: [bodyMetrics.userId, bodyMetrics.date],
        set: {
          weightKg: sql`coalesce(excluded.weight_kg, ${bodyMetrics.weightKg})`,
          bodyFatPct: sql`coalesce(excluded.body_fat_pct, ${bodyMetrics.bodyFatPct})`,
          restingHr: sql`coalesce(excluded.resting_hr, ${bodyMetrics.restingHr})`,
          hrvMs: sql`coalesce(excluded.hrv_ms, ${bodyMetrics.hrvMs})`,
          sleepHours: sql`coalesce(excluded.sleep_hours, ${bodyMetrics.sleepHours})`,
          caloriesIn: sql`coalesce(excluded.calories_in, ${bodyMetrics.caloriesIn})`,
          vo2maxReported: sql`coalesce(excluded.vo2max_reported, ${bodyMetrics.vo2maxReported})`,
          updatedAt: new Date(),
        },
      });
  }
}

/** Fill profile fields that are still empty – never overwrite what the user typed. */
export async function fillEmptyProfile(userId: string, profile: HealthProfile) {
  const current = (await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1))[0];
  if (!current) return;
  const patch: Partial<typeof profiles.$inferInsert> = {};
  if (!current.birthDate && profile.birthDate) patch.birthDate = profile.birthDate;
  if (!current.sex && profile.sex) patch.sex = profile.sex;
  if (!current.heightCm && profile.heightCm) patch.heightCm = profile.heightCm;
  if (Object.keys(patch).length) await db.update(profiles).set(patch).where(eq(profiles.userId, userId));
}
