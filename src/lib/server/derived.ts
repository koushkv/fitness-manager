import type { Activity } from "@/lib/db/schema";
import { activityLoad, type LoadResult } from "@/lib/analysis/load";
import { estimateCalories, type CalorieSource } from "@/lib/analysis/calories";
import { isSport, type Sport } from "@/lib/analysis/sports";
import type { AthleteContext } from "./athlete";

type ActivityLike = Pick<
  Activity,
  | "sport"
  | "movingS"
  | "elapsedS"
  | "hrHistogram"
  | "normalizedPower"
  | "ngpSpeed"
  | "rpe"
  | "deviceCalories"
  | "avgPower"
  | "gapSpeed"
  | "avgSpeed"
>;

export function sportOf(a: { sport: string }): Sport {
  return isSport(a.sport) ? a.sport : "other";
}

export function loadFor(a: ActivityLike, ctx: AthleteContext): LoadResult | null {
  return activityLoad(
    {
      sport: sportOf(a),
      movingS: a.movingS,
      hrHistogram: a.hrHistogram ?? null,
      normalizedPower: a.normalizedPower ?? null,
      ngpSpeed: a.ngpSpeed ?? null,
      rpe: a.rpe ?? null,
    },
    ctx.physiology,
  );
}

export function caloriesFor(a: ActivityLike, ctx: AthleteContext): { kcal: number; source: CalorieSource } | null {
  return estimateCalories(
    {
      sport: sportOf(a),
      movingS: a.movingS,
      elapsedS: a.elapsedS,
      deviceCalories: a.deviceCalories ?? null,
      avgPower: a.avgPower ?? null,
      hrHistogram: a.hrHistogram ?? null,
      gapSpeed: a.gapSpeed ?? null,
      avgSpeed: a.avgSpeed ?? null,
    },
    ctx.body,
  );
}

export const LOAD_SOURCE_LABEL: Record<string, string> = {
  power: "Power (TSS)",
  heart_rate: "Heart rate (hrTSS from TRIMP)",
  pace: "Pace (rTSS)",
  rpe: "Perceived effort",
};

export const CALORIE_SOURCE_LABEL: Record<CalorieSource, string> = {
  device: "Recorded by device",
  power: "From power meter work",
  heart_rate: "Estimated from heart rate (Keytel 2005)",
  speed: "Estimated from pace (ACSM equations)",
  met: "Estimated from activity type (MET)",
};
