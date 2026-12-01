import type { SteadyWindow } from "./types";
import { median } from "./stats";

/**
 * Daniels & Gilbert (1979) oxygen cost of running at velocity v (m/min),
 * ml·kg⁻¹·min⁻¹. Used by the VDOT system (Daniels' Running Formula).
 */
export function danielsVO2(vMetersPerMin: number): number {
  return -4.6 + 0.182258 * vMetersPerMin + 0.000104 * vMetersPerMin ** 2;
}

/** Fraction of VO2max sustainable for a race lasting `minutes` (Daniels & Gilbert). */
export function danielsFraction(minutes: number): number {
  return (
    0.8 + 0.1894393 * Math.exp(-0.012778 * minutes) + 0.2989558 * Math.exp(-0.1932605 * minutes)
  );
}

/** VDOT ("effective VO2max") from a maximal race effort. */
export function vdot(distanceM: number, timeS: number): number | null {
  if (!(distanceM > 0 && timeS > 0)) return null;
  const minutes = timeS / 60;
  const v = distanceM / minutes;
  const value = danielsVO2(v) / danielsFraction(minutes);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** Velocity (m/min) at which running costs `vo2` ml/kg/min (inverse of danielsVO2). */
export function velocityForVO2(vo2: number): number {
  const a = 0.000104;
  const b = 0.182258;
  const c = -4.6 - vo2;
  return (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
}

/** Race time (s) predicted for `distanceM` at a given VDOT (bisection; VDOT(t) is monotonic). */
export function predictRaceTime(vdotValue: number, distanceM: number): number | null {
  if (!(vdotValue > 0 && distanceM > 0)) return null;
  let lo = distanceM / 12; // faster than any human
  let hi = distanceM / 0.5; // slower than walking
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    const v = vdot(distanceM, mid)!;
    if (v > vdotValue) lo = mid;
    else hi = mid;
    if (hi - lo < 0.05) break;
  }
  return (lo + hi) / 2;
}

/** Riegel P. (1981) endurance model: T2 = T1 × (D2/D1)^1.06 */
export function riegel(timeS: number, fromM: number, toM: number, exponent = 1.06): number {
  return timeS * (toM / fromM) ** exponent;
}

export interface TrainingPaces {
  /** speeds in m/s */
  easy: [number, number];
  marathon: number;
  threshold: number;
  interval: number;
  repetition: number;
}

/**
 * Daniels' training intensities derived from VDOT.
 * E: 59–74% VO2max, M: predicted marathon pace, T: ~88% (≈ 60-minute race pace),
 * I: 100% (vVO2max), R: predicted mile race pace.
 */
export function trainingPaces(vdotValue: number): TrainingPaces {
  const mps = (vo2: number) => velocityForVO2(vo2) / 60;
  const marathon = predictRaceTime(vdotValue, 42195)!;
  const mile = predictRaceTime(vdotValue, 1609.344)!;
  return {
    easy: [mps(vdotValue * 0.59), mps(vdotValue * 0.74)],
    marathon: 42195 / marathon,
    threshold: mps(vdotValue * 0.88),
    interval: mps(vdotValue * 1.0),
    repetition: 1609.344 / mile,
  };
}

/** ACSM metabolic equation for running on the flat: VO2 = 0.2·S + 3.5 (S in m/min). */
export function acsmRunningVO2(speedMps: number, grade = 0): number {
  const s = speedMps * 60;
  return 0.2 * s + 0.9 * s * Math.max(0, grade) + 3.5;
}

/** ACSM walking: VO2 = 0.1·S + 1.8·S·G + 3.5 */
export function acsmWalkingVO2(speedMps: number, grade = 0): number {
  const s = speedMps * 60;
  return 0.1 * s + 1.8 * s * Math.max(0, grade) + 3.5;
}

export interface HrVo2Estimate {
  value: number;
  windows: number;
  minutes: number;
}

/**
 * Sub-maximal VO2max estimate from steady-state running windows, using the
 * ACSM running equation for the oxygen cost of the (grade-adjusted) speed and the
 * %HRR ≈ %VO2R relationship (Swain & Leutholtz, 1997):
 *   VO2max = 3.5 + (VO2(v) − 3.5) / ((HR − HRrest) / (HRmax − HRrest))
 * Windows below 60% or above 95% of HRR are rejected (extrapolation too unreliable
 * / not steady state). Requires at least 5 minutes of qualifying data.
 */
export function estimateVo2maxFromWindows(
  windows: SteadyWindow[] | null | undefined,
  maxHr: number | null | undefined,
  restingHr: number | null | undefined,
): HrVo2Estimate | null {
  if (!windows?.length || !maxHr || !restingHr || maxHr <= restingHr) return null;
  const values: number[] = [];
  let seconds = 0;
  for (const [speed, hr, dur] of windows) {
    const f = (hr - restingHr) / (maxHr - restingHr);
    if (f < 0.6 || f > 0.95) continue;
    const vo2 = acsmRunningVO2(speed);
    const est = 3.5 + (vo2 - 3.5) / f;
    if (est < 15 || est > 90) continue;
    // weight by duration (windows are ~60 s, so replicate by minutes)
    const reps = Math.max(1, Math.round(dur / 60));
    for (let i = 0; i < reps; i++) values.push(est);
    seconds += dur;
  }
  if (seconds < 300) return null;
  const m = median(values);
  return m === null ? null : { value: m, windows: values.length, minutes: seconds / 60 };
}

/**
 * Uth N. et al. (2004) Eur J Appl Physiol 91:111-115: VO2max ≈ 15.3 × HRmax / HRrest.
 * Population-level estimate (SEE ≈ 0.27 L/min in the original study). Shown only as a rough reference.
 */
export function uthVo2max(maxHr: number, restingHr: number): number | null {
  if (!(maxHr > 0 && restingHr > 0)) return null;
  return (15.3 * maxHr) / restingHr;
}
