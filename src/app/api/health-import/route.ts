import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { bodyMetrics, profiles } from "@/lib/db/schema";
import { getProfile } from "@/lib/auth/dal";
import { bulkHealthSchema } from "@/lib/validation";
import { ApiError, apiError, assertSameOrigin, readJsonBody, requireApiUser } from "@/lib/server/api";
import { eq } from "drizzle-orm";

export const maxDuration = 60;

/** Upsert daily health metrics (Apple Health import). Existing values are only replaced by non-empty imports. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await requireApiUser();
    const parsed = bulkHealthSchema.safeParse(await readJsonBody(req));
    if (!parsed.success) throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid data");
    const { daily, profile } = parsed.data;
    for (let i = 0; i < daily.length; i += 500) {
      const chunk = daily.slice(i, i + 500);
      await db
        .insert(bodyMetrics)
        .values(
          chunk.map((d) => ({
            userId: user.id,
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
    if (profile) {
      // only fill profile fields that are still empty – never overwrite what the user typed
      const current = await getProfile(user.id);
      const patch: Partial<typeof profiles.$inferInsert> = {};
      if (!current.birthDate && profile.birthDate) patch.birthDate = profile.birthDate;
      if (!current.sex && profile.sex) patch.sex = profile.sex;
      if (!current.heightCm && profile.heightCm) patch.heightCm = profile.heightCm;
      if (Object.keys(patch).length) await db.update(profiles).set(patch).where(eq(profiles.userId, user.id));
    }
    return NextResponse.json({ ok: true, days: daily.length });
  } catch (e) {
    return apiError(e);
  }
}
