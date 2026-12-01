import type { Sex } from "./hr";
import { type Sport, SPORT_MET, sportFamily } from "./sports";
import type { HrHistogram } from "./types";
import { acsmRunningVO2, acsmWalkingVO2 } from "./vo2";

export type CalorieSource = "device" | "power" | "heart_rate" | "speed" | "met";

/**
 * Keytel L.R. et al. (2005) "Prediction of energy expenditure from heart rate
 * monitoring during submaximal exercise", J Sports Sci 23:289-297
 * (equation without VO2max). Returns kcal/min.
 */
export function keytelKcalPerMin(hr: number, weightKg: number, age: number, sex: Sex): number {
  const kj =
    sex === "female"
      ? -20.4022 + 0.4472 * hr - 0.1263 * weightKg + 0.074 * age
      : -55.0969 + 0.6309 * hr + 0.1988 * weightKg + 0.2017 * age;
  return kj / 4.184;
}

export interface CalorieInputs {
  sport: Sport;
  movingS: number;
  elapsedS: number;
  deviceCalories: number | null;
  avgPower: number | null;
  hrHistogram: HrHistogram | null;
  gapSpeed: number | null;
  avgSpeed: number | null;
}

export interface BodyInfo {
  weightKg: number | null;
  age: number | null;
  sex: Sex | null;
}

/**
 * Energy expenditure with the most direct source available:
 *  1. calories recorded by the device
 *  2. mechanical work from a power meter (gross efficiency ≈ 24%: kcal ≈ kJ)
 *  3. heart rate (Keytel 2005) – needs weight, age and sex
 *  4. ACSM metabolic equations from (grade adjusted) speed – walking/running
 *  5. MET value (2024 Compendium of Physical Activities) × weight × time
 */
export function estimateCalories(a: CalorieInputs, body: BodyInfo): { kcal: number; source: CalorieSource } | null {
  if (a.deviceCalories && a.deviceCalories > 0) return { kcal: a.deviceCalories, source: "device" };
  const minutes = a.movingS / 60;
  if (!(minutes > 0)) return null;
  const family = sportFamily(a.sport);

  if (family === "ride" && a.avgPower && a.avgPower > 0) {
    const kj = (a.avgPower * a.movingS) / 1000;
    return { kcal: kj / (0.24 * 4.184), source: "power" };
  }
  if (a.hrHistogram?.length && body.weightKg && body.age && body.sex) {
    let kcal = 0;
    let covered = 0;
    for (const [bpm, sec] of a.hrHistogram) {
      // Keytel was derived from exercise heart rates; floor at ~1 kcal/min (roughly resting)
      kcal += Math.max(1, keytelKcalPerMin(bpm, body.weightKg, body.age, body.sex)) * (sec / 60);
      covered += sec;
    }
    if (covered >= a.movingS * 0.5) {
      // scale to moving time if the HR strap dropped out briefly
      return { kcal: kcal * (a.movingS / covered), source: "heart_rate" };
    }
  }
  if (body.weightKg && (family === "run" || family === "foot")) {
    const v = a.gapSpeed ?? a.avgSpeed;
    if (v && v > 0) {
      const running = family === "run" || v > 2.2;
      const vo2 = running ? acsmRunningVO2(v) : acsmWalkingVO2(v);
      // 1 L O2 ≈ 5 kcal
      return { kcal: (vo2 * body.weightKg * minutes * 5) / 1000, source: "speed" };
    }
  }
  if (body.weightKg) {
    const met = SPORT_MET[a.sport] ?? 4;
    return { kcal: met * body.weightKg * (minutes / 60), source: "met" };
  }
  return null;
}

/** Mifflin-St Jeor resting metabolic rate (kcal/day). */
export function mifflinStJeor(weightKg: number, heightCm: number, age: number, sex: Sex): number {
  return 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === "female" ? -161 : 5);
}
