import "server-only";
import { cache } from "react";
import { and, asc, eq, gte, inArray, isNotNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { activities, bodyMetrics } from "@/lib/db/schema";
import { estimateVo2maxFromWindows, predictRaceTime, riegel, uthVo2max, vdot } from "@/lib/analysis/vo2";
import { median } from "@/lib/analysis/stats";
import { SPORT_GROUPS } from "@/lib/analysis/sports";
import type { AthleteContext } from "./athlete";

const DAY = 86400000;

export interface Vo2Point {
  t: number;
  value: number;
  activityId?: string;
}

export interface Vo2Summary {
  /** HR–speed estimate per qualifying run (last 2 years) */
  hrMethod: Vo2Point[];
  /** current HR-method estimate: median of qualifying runs in the last 42 days */
  hrCurrent: { value: number; runs: number } | null;
  /** device (Apple Watch) reported VO2max */
  device: Vo2Point[];
  deviceLatest: Vo2Point | null;
  vdot: AthleteContext["currentVdot"];
  uth: number | null;
}

export const getVo2Summary = cache(async (ctx: AthleteContext): Promise<Vo2Summary> => {
  const since = new Date(Date.now() - 730 * DAY);
  const runSports = SPORT_GROUPS.find((g) => g.key === "run")!.sports;
  const [runs, device] = await Promise.all([
    db
      .select({ id: activities.id, startTime: activities.startTime, windows: activities.steadyWindows })
      .from(activities)
      .where(
        and(
          eq(activities.userId, ctx.userId),
          gte(activities.startTime, since),
          isNotNull(activities.steadyWindows),
          inArray(activities.sport, runSports),
        ),
      )
      .orderBy(asc(activities.startTime)),
    db
      .select({ date: bodyMetrics.date, v: bodyMetrics.vo2maxReported })
      .from(bodyMetrics)
      .where(and(eq(bodyMetrics.userId, ctx.userId), isNotNull(bodyMetrics.vo2maxReported)))
      .orderBy(asc(bodyMetrics.date)),
  ]);
  const hrMethod: Vo2Point[] = [];
  for (const r of runs) {
    const e = estimateVo2maxFromWindows(r.windows, ctx.maxHr?.value, ctx.restingHr?.value);
    if (e) hrMethod.push({ t: r.startTime.getTime(), value: e.value, activityId: r.id });
  }
  const recent = hrMethod.filter((p) => p.t >= Date.now() - 42 * DAY);
  const hrCurrent = recent.length >= 2 ? { value: median(recent.map((p) => p.value))!, runs: recent.length } : null;
  const devicePts = device.map((d) => ({ t: Date.parse(`${d.date}T12:00:00Z`), value: d.v! }));
  return {
    hrMethod,
    hrCurrent,
    device: devicePts,
    deviceLatest: devicePts.length ? devicePts[devicePts.length - 1] : null,
    vdot: ctx.currentVdot,
    uth: ctx.maxHr && ctx.restingHr ? uthVo2max(ctx.maxHr.value, ctx.restingHr.value) : null,
  };
});

export const RACE_DISTANCES = [
  { key: "1mile", label: "1 mile", m: 1609.344 },
  { key: "5k", label: "5K", m: 5000 },
  { key: "10k", label: "10K", m: 10000 },
  { key: "half_marathon", label: "Half marathon", m: 21097.5 },
  { key: "marathon", label: "Marathon", m: 42195 },
];

export function racePredictions(ctx: AthleteContext, bestEffortForSource?: { distanceM: number; elapsedS: number } | null) {
  const v = ctx.currentVdot;
  if (!v) return null;
  return RACE_DISTANCES.map((r) => ({
    ...r,
    vdotTime: predictRaceTime(v.value, r.m)!,
    riegelTime: bestEffortForSource ? riegel(bestEffortForSource.elapsedS, bestEffortForSource.distanceM, r.m) : null,
  }));
}

export { vdot };
