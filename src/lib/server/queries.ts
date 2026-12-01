import "server-only";
import { cache } from "react";
import { and, asc, desc, eq, gte, inArray, isNotNull, lt, lte, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  activities,
  activityStreams,
  bestEfforts,
  segmentEfforts,
  segments,
  strengthSets,
  type Activity,
} from "@/lib/db/schema";
import { type Sport, sportFamily } from "@/lib/analysis/sports";
import { fingerprintDistance } from "@/lib/analysis/geo";
import { fitnessSeries, type FitnessPoint } from "@/lib/analysis/load";
import { addDays, localDateKey } from "@/lib/format";
import type { AthleteContext } from "./athlete";
import { loadFor } from "./derived";

export const getActivity = cache(async (userId: string, id: string): Promise<Activity | null> => {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const rows = await db
    .select()
    .from(activities)
    .where(and(eq(activities.id, id), eq(activities.userId, userId)))
    .limit(1);
  return rows[0] ?? null;
});

export async function getStreams(activityId: string) {
  const rows = await db.select().from(activityStreams).where(eq(activityStreams.activityId, activityId)).limit(1);
  return rows[0]?.data ?? null;
}

/** All-time rank (1 = fastest ever) of each best effort recorded in an activity. */
export async function bestEffortsWithRank(userId: string, activityId: string) {
  const rows = await db
    .select({
      key: bestEfforts.effortKey,
      distanceM: bestEfforts.distanceM,
      elapsedS: bestEfforts.elapsedS,
      startOffsetS: bestEfforts.startOffsetS,
      rank: sql<number>`(select count(*) + 1 from ${bestEfforts} b2 where b2.user_id = ${userId} and b2.effort_key = ${bestEfforts.effortKey} and b2.elapsed_s < ${bestEfforts.elapsedS})`,
    })
    .from(bestEfforts)
    .where(and(eq(bestEfforts.userId, userId), eq(bestEfforts.activityId, activityId)))
    .orderBy(asc(bestEfforts.distanceM));
  return rows.map((r) => ({ ...r, rank: Number(r.rank) }));
}

export type MatchedActivity = Pick<
  Activity,
  "id" | "name" | "startTime" | "distanceM" | "movingS" | "elapsedS" | "avgSpeed" | "avgHr" | "avgPower" | "elevationGainM"
>;

/** Activities on (approximately) the same route: same sport family, ±7% distance, similar path. */
export async function matchedActivities(userId: string, a: Activity): Promise<MatchedActivity[]> {
  if (!a.fingerprint || !a.distanceM) return [];
  const candidates = await db
    .select({
      id: activities.id,
      name: activities.name,
      startTime: activities.startTime,
      distanceM: activities.distanceM,
      movingS: activities.movingS,
      elapsedS: activities.elapsedS,
      avgSpeed: activities.avgSpeed,
      avgHr: activities.avgHr,
      avgPower: activities.avgPower,
      elevationGainM: activities.elevationGainM,
      sport: activities.sport,
      fingerprint: activities.fingerprint,
    })
    .from(activities)
    .where(
      and(
        eq(activities.userId, userId),
        ne(activities.id, a.id),
        isNotNull(activities.fingerprint),
        gte(activities.distanceM, a.distanceM * 0.93),
        lte(activities.distanceM, a.distanceM * 1.07),
      ),
    );
  const fam = sportFamily(a.sport as Sport);
  const tolerance = Math.max(60, Math.min(200, a.distanceM * 0.01));
  return candidates
    .filter(
      (c) =>
        sportFamily(c.sport as Sport) === fam &&
        c.fingerprint &&
        fingerprintDistance(c.fingerprint, a.fingerprint!) < tolerance,
    )
    .map((c) => ({
      id: c.id,
      name: c.name,
      startTime: c.startTime,
      distanceM: c.distanceM,
      movingS: c.movingS,
      elapsedS: c.elapsedS,
      avgSpeed: c.avgSpeed,
      avgHr: c.avgHr,
      avgPower: c.avgPower,
      elevationGainM: c.elevationGainM,
    }))
    .sort((x, y) => x.startTime.getTime() - y.startTime.getTime());
}

export async function segmentEffortsForActivity(userId: string, activityId: string) {
  const rows = await db
    .select({
      id: segmentEfforts.id,
      segmentId: segmentEfforts.segmentId,
      name: segments.name,
      distanceM: segments.distanceM,
      elapsedS: segmentEfforts.elapsedS,
      startOffsetS: segmentEfforts.startOffsetS,
      avgHr: segmentEfforts.avgHr,
      avgPower: segmentEfforts.avgPower,
      rank: sql<number>`(select count(*) + 1 from ${segmentEfforts} e2 where e2.segment_id = ${segmentEfforts.segmentId} and e2.elapsed_s < ${segmentEfforts.elapsedS})`,
      total: sql<number>`(select count(*) from ${segmentEfforts} e3 where e3.segment_id = ${segmentEfforts.segmentId})`,
    })
    .from(segmentEfforts)
    .innerJoin(segments, eq(segments.id, segmentEfforts.segmentId))
    .where(and(eq(segmentEfforts.userId, userId), eq(segmentEfforts.activityId, activityId)))
    .orderBy(asc(segmentEfforts.startOffsetS));
  return rows.map((r) => ({ ...r, rank: Number(r.rank), total: Number(r.total) }));
}

export async function strengthSetsForActivity(userId: string, activityId: string) {
  return db
    .select()
    .from(strengthSets)
    .where(and(eq(strengthSets.userId, userId), eq(strengthSets.activityId, activityId)))
    .orderBy(asc(strengthSets.setIndex));
}

/** Lightweight columns used for aggregates (training log, totals, load). */
export const LIGHT_COLUMNS = {
  id: activities.id,
  name: activities.name,
  sport: activities.sport,
  workoutType: activities.workoutType,
  startTime: activities.startTime,
  elapsedS: activities.elapsedS,
  movingS: activities.movingS,
  distanceM: activities.distanceM,
  elevationGainM: activities.elevationGainM,
  avgSpeed: activities.avgSpeed,
  gapSpeed: activities.gapSpeed,
  ngpSpeed: activities.ngpSpeed,
  avgHr: activities.avgHr,
  maxHr: activities.maxHr,
  avgPower: activities.avgPower,
  normalizedPower: activities.normalizedPower,
  hrHistogram: activities.hrHistogram,
  rpe: activities.rpe,
  deviceCalories: activities.deviceCalories,
  decouplingPct: activities.decouplingPct,
  efficiencyFactor: activities.efficiencyFactor,
  hasGps: activities.hasGps,
  polyline: activities.polyline,
  trainer: activities.trainer,
};

export type LightActivity = Awaited<ReturnType<typeof activitiesBetween>>[number];

export async function activitiesBetween(userId: string, from: Date, to: Date) {
  return db
    .select(LIGHT_COLUMNS)
    .from(activities)
    .where(and(eq(activities.userId, userId), gte(activities.startTime, from), lt(activities.startTime, to)))
    .orderBy(asc(activities.startTime));
}

export async function recentActivities(userId: string, limit: number, offset = 0) {
  return db
    .select(LIGHT_COLUMNS)
    .from(activities)
    .where(eq(activities.userId, userId))
    .orderBy(desc(activities.startTime))
    .limit(limit)
    .offset(offset);
}

export async function firstActivityDate(userId: string): Promise<Date | null> {
  const r = await db
    .select({ t: sql<Date | null>`min(${activities.startTime})` })
    .from(activities)
    .where(eq(activities.userId, userId));
  return r[0]?.t ? new Date(r[0].t) : null;
}

export interface FitnessTimeline {
  series: FitnessPoint[];
  /** per-day breakdown of load by activity */
  byDay: Map<string, { id: string; name: string; sport: string; load: number; source: string }[]>;
  activitiesWithoutLoad: number;
  totalActivities: number;
}

/**
 * Daily training load and the CTL/ATL/TSB model from the first activity up to today
 * (in the athlete's time zone), using the athlete's current physiology settings.
 */
export const getFitnessTimeline = cache(async (ctx: AthleteContext): Promise<FitnessTimeline | null> => {
  const first = await firstActivityDate(ctx.userId);
  if (!first) return null;
  const rows = await db
    .select({
      id: activities.id,
      name: activities.name,
      sport: activities.sport,
      startTime: activities.startTime,
      movingS: activities.movingS,
      elapsedS: activities.elapsedS,
      hrHistogram: activities.hrHistogram,
      normalizedPower: activities.normalizedPower,
      ngpSpeed: activities.ngpSpeed,
      rpe: activities.rpe,
      deviceCalories: activities.deviceCalories,
      avgPower: activities.avgPower,
      gapSpeed: activities.gapSpeed,
      avgSpeed: activities.avgSpeed,
    })
    .from(activities)
    .where(eq(activities.userId, ctx.userId))
    .orderBy(asc(activities.startTime));
  const byDay = new Map<string, { id: string; name: string; sport: string; load: number; source: string }[]>();
  let without = 0;
  for (const r of rows) {
    const l = loadFor(r, ctx);
    if (!l) {
      without++;
      continue;
    }
    const day = localDateKey(r.startTime, ctx.tz);
    const arr = byDay.get(day) ?? [];
    arr.push({ id: r.id, name: r.name, sport: r.sport, load: l.load, source: l.source });
    byDay.set(day, arr);
  }
  const startDay = localDateKey(first, ctx.tz);
  const today = localDateKey(new Date(), ctx.tz);
  const daily: { date: string; load: number }[] = [];
  for (let d = startDay; d <= today; d = addDays(d, 1)) {
    const items = byDay.get(d);
    daily.push({ date: d, load: items ? items.reduce((a, b) => a + b.load, 0) : 0 });
  }
  return { series: fitnessSeries(daily), byDay, activitiesWithoutLoad: without, totalActivities: rows.length };
});

export async function activityIdsWithStrength(userId: string, ids: string[]) {
  if (!ids.length) return new Set<string>();
  const rows = await db
    .selectDistinct({ id: strengthSets.activityId })
    .from(strengthSets)
    .where(and(eq(strengthSets.userId, userId), inArray(strengthSets.activityId, ids)));
  return new Set(rows.map((r) => r.id));
}
