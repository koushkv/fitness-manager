import { banisterTrimp, estimateLthr, type Sex, trimpOneHourAtLthr } from "./hr";
import { tss } from "./power";
import { type Sport, sportFamily } from "./sports";
import type { HrHistogram } from "./types";

export type LoadSource = "power" | "heart_rate" | "pace" | "rpe";

export interface LoadInputs {
  sport: Sport;
  movingS: number;
  hrHistogram: HrHistogram | null;
  normalizedPower: number | null;
  ngpSpeed: number | null;
  rpe: number | null;
}

export interface Physiology {
  maxHr: number | null;
  restingHr: number | null;
  lthr: number | null;
  ftp: number | null;
  /** Threshold running speed (m/s) */
  thresholdSpeed: number | null;
  sex: Sex | null;
}

export interface LoadResult {
  /** Training stress on a TSS-like scale: 100 = one hour at threshold. */
  load: number;
  source: LoadSource;
  /** Raw Banister TRIMP when HR based */
  trimp?: number;
  intensity?: number;
}

/**
 * Estimated stress per hour by session RPE (CR-10), following the commonly used
 * TrainingPeaks guidance for estimating TSS by perceived effort.
 */
const RPE_TSS_PER_HOUR = [0, 20, 30, 40, 50, 60, 70, 80, 100, 120, 140];

/**
 * Training load for one activity, choosing the most objective available source:
 * power (cycling, needs FTP) → heart rate (hrTSS from Banister TRIMP, needs HRmax &
 * HRrest) → pace (running rTSS, needs threshold pace) → session RPE.
 */
export function activityLoad(a: LoadInputs, p: Physiology): LoadResult | null {
  const hours = a.movingS / 3600;
  if (!(hours > 0)) return null;
  const family = sportFamily(a.sport);

  if (family === "ride" && a.normalizedPower && p.ftp) {
    return {
      load: tss(a.movingS, a.normalizedPower, p.ftp),
      source: "power",
      intensity: a.normalizedPower / p.ftp,
    };
  }
  if (a.hrHistogram?.length && p.maxHr && p.restingHr && p.maxHr > p.restingHr) {
    const trimp = banisterTrimp(a.hrHistogram, p.maxHr, p.restingHr, p.sex);
    const lthr = p.lthr ?? estimateLthr(p.maxHr, p.restingHr);
    const ref = trimpOneHourAtLthr(lthr, p.maxHr, p.restingHr, p.sex);
    if (ref > 0 && trimp > 0) return { load: (trimp / ref) * 100, source: "heart_rate", trimp };
  }
  if (family === "run" && a.ngpSpeed && p.thresholdSpeed) {
    const intensity = a.ngpSpeed / p.thresholdSpeed;
    return { load: hours * intensity * intensity * 100, source: "pace", intensity };
  }
  if (a.rpe && a.rpe >= 1 && a.rpe <= 10) {
    return { load: hours * RPE_TSS_PER_HOUR[Math.round(a.rpe)], source: "rpe" };
  }
  return null;
}

export interface FitnessPoint {
  date: string;
  load: number;
  /** Chronic training load (42-day EWMA) – "Fitness" */
  ctl: number;
  /** Acute training load (7-day EWMA) – "Fatigue" */
  atl: number;
  /** Training stress balance = yesterday's CTL − yesterday's ATL – "Form" */
  tsb: number;
}

/**
 * Banister impulse-response / Coggan Performance Manager model.
 * `daily` must be a contiguous list of days (missing days with load 0).
 */
export function fitnessSeries(
  daily: { date: string; load: number }[],
  ctlDays = 42,
  atlDays = 7,
  seed = { ctl: 0, atl: 0 },
): FitnessPoint[] {
  const kc = 1 - Math.exp(-1 / ctlDays);
  const ka = 1 - Math.exp(-1 / atlDays);
  let ctl = seed.ctl;
  let atl = seed.atl;
  const out: FitnessPoint[] = [];
  for (const { date, load } of daily) {
    const tsb = ctl - atl;
    ctl = ctl + (load - ctl) * kc;
    atl = atl + (load - atl) * ka;
    out.push({ date, load, ctl, atl, tsb });
  }
  return out;
}

/** Project CTL/ATL forward assuming a constant daily load. */
export function projectFitness(last: FitnessPoint, days: number, dailyLoad: number, startDate: Date) {
  const kc = 1 - Math.exp(-1 / 42);
  const ka = 1 - Math.exp(-1 / 7);
  let { ctl, atl } = last;
  const out: { date: string; ctl: number; atl: number; tsb: number }[] = [];
  for (let i = 1; i <= days; i++) {
    const tsb = ctl - atl;
    ctl = ctl + (dailyLoad - ctl) * kc;
    atl = atl + (dailyLoad - atl) * ka;
    const d = new Date(startDate.getTime() + i * 86400000);
    out.push({ date: d.toISOString().slice(0, 10), ctl, atl, tsb });
  }
  return out;
}

/** Daily load required to move CTL from `ctl` to `target` in `days` days at a constant load. */
export function dailyLoadForTargetCtl(ctl: number, target: number, days: number): number {
  const decay = Math.exp(-days / 42);
  // ctl_n = L + (ctl0 - L) * decay  →  L = (target - ctl0*decay) / (1 - decay)
  return (target - ctl * decay) / (1 - decay);
}

export function formLabel(tsb: number): { label: string; tone: "fresh" | "neutral" | "optimal" | "high-risk" | "transition" } {
  if (tsb > 25) return { label: "Transition / detraining", tone: "transition" };
  if (tsb > 5) return { label: "Fresh", tone: "fresh" };
  if (tsb > -10) return { label: "Neutral", tone: "neutral" };
  if (tsb > -30) return { label: "Optimal training", tone: "optimal" };
  return { label: "High risk of overtraining", tone: "high-risk" };
}
