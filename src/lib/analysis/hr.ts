import type { HrHistogram } from "./types";

export type Sex = "male" | "female";
export type HrZoneMethod = "max" | "hrr" | "lthr" | "custom";

export interface Zone {
  index: number;
  name: string;
  /** inclusive lower bound (bpm or W) */
  min: number;
  /** exclusive upper bound (bpm or W); Infinity for the top zone */
  max: number;
}

const HR_ZONE_NAMES = ["Recovery", "Endurance", "Tempo", "Threshold", "Anaerobic"];

/** Tanaka H. et al. (2001) JACC 37:153-156: HRmax = 208 − 0.7 × age */
export function tanakaMaxHr(age: number): number {
  return Math.round(208 - 0.7 * age);
}

/**
 * Build 5 heart-rate zones.
 *  - max:  50/60/70/80/90 % of HRmax
 *  - hrr:  Karvonen, same percentages of heart-rate reserve
 *  - lthr: Friel, <85 / 85-89 / 90-94 / 95-99 / ≥100 % of LTHR
 *  - custom: user supplied upper bounds of zones 1..4
 */
export function hrZones(opts: {
  method: HrZoneMethod;
  maxHr: number | null;
  restingHr?: number | null;
  lthr?: number | null;
  custom?: number[] | null;
}): Zone[] | null {
  const { method, maxHr, restingHr, lthr, custom } = opts;
  let bounds: number[] | null = null; // upper bounds of Z1..Z4
  if (method === "custom" && custom && custom.length === 4) {
    bounds = [...custom];
  } else if (method === "lthr" && lthr) {
    bounds = [0.85, 0.9, 0.95, 1.0].map((p) => Math.round(lthr * p));
  } else if (method === "hrr" && maxHr && restingHr && maxHr > restingHr) {
    bounds = [0.6, 0.7, 0.8, 0.9].map((p) => Math.round(restingHr + p * (maxHr - restingHr)));
  } else if (maxHr) {
    bounds = [0.6, 0.7, 0.8, 0.9].map((p) => Math.round(maxHr * p));
  }
  if (!bounds) return null;
  const zones: Zone[] = [];
  let lo = 0;
  for (let i = 0; i < 5; i++) {
    const hi = i < 4 ? bounds[i] : Infinity;
    zones.push({ index: i + 1, name: HR_ZONE_NAMES[i], min: lo, max: hi });
    lo = hi;
  }
  return zones;
}

/** Coggan power zones (7) as % of FTP. */
export function powerZones(ftp: number | null): Zone[] | null {
  if (!ftp) return null;
  const names = [
    "Active Recovery",
    "Endurance",
    "Tempo",
    "Threshold",
    "VO2max",
    "Anaerobic",
    "Neuromuscular",
  ];
  const ups = [0.55, 0.75, 0.9, 1.05, 1.2, 1.5, Infinity];
  let lo = 0;
  return ups.map((p, i) => {
    const hi = p === Infinity ? Infinity : Math.round(ftp * p);
    const z = { index: i + 1, name: names[i], min: lo, max: hi };
    lo = hi;
    return z;
  });
}

export function timeInZones(hist: [number, number][], zones: Zone[]): number[] {
  const out = zones.map(() => 0);
  for (const [v, s] of hist) {
    const z = zones.findIndex((zz) => v >= zz.min && v < zz.max);
    if (z >= 0) out[z] += s;
  }
  return out;
}

/** Sex-specific Banister weighting coefficients. */
export function trimpCoefficients(sex: Sex | null | undefined): { k: number; b: number } {
  return sex === "female" ? { k: 0.86, b: 1.67 } : { k: 0.64, b: 1.92 };
}

/**
 * Banister TRIMP computed sample-by-sample from a heart-rate histogram:
 * Σ minutes × HRr × k × e^(b·HRr), HRr = (HR − HRrest) / (HRmax − HRrest).
 */
export function banisterTrimp(
  hist: HrHistogram,
  maxHr: number,
  restingHr: number,
  sex: Sex | null | undefined,
): number {
  if (!(maxHr > restingHr)) return 0;
  const { k, b } = trimpCoefficients(sex);
  let total = 0;
  for (const [bpm, sec] of hist) {
    const x = Math.max(0, Math.min(1, (bpm - restingHr) / (maxHr - restingHr)));
    total += (sec / 60) * x * k * Math.exp(b * x);
  }
  return total;
}

/** TRIMP for one hour held exactly at LTHR – used to normalise TRIMP onto a TSS-like scale (hrTSS). */
export function trimpOneHourAtLthr(lthr: number, maxHr: number, restingHr: number, sex: Sex | null | undefined) {
  if (!(maxHr > restingHr)) return 0;
  const { k, b } = trimpCoefficients(sex);
  const x = Math.max(0, Math.min(1, (lthr - restingHr) / (maxHr - restingHr)));
  return 60 * x * k * Math.exp(b * x);
}

/** When no LTHR is configured we estimate it at 85 % of heart-rate reserve. */
export function estimateLthr(maxHr: number, restingHr: number): number {
  return Math.round(restingHr + 0.85 * (maxHr - restingHr));
}

/** Time-weighted histogram (rounded bpm → seconds). Gaps longer than 30 s are not counted. */
export function buildHistogram(
  t: number[],
  values: (number | null)[],
  bucket = 1,
  maxGap = 30,
): [number, number][] {
  const map = new Map<number, number>();
  for (let i = 0; i < t.length; i++) {
    const v = values[i];
    if (v === null || v === undefined || !Number.isFinite(v)) continue;
    if (i + 1 >= t.length) break;
    const dt = t[i + 1] - t[i];
    if (dt <= 0 || dt > maxGap) continue;
    const key = Math.floor(v / bucket) * bucket;
    map.set(key, (map.get(key) ?? 0) + dt);
  }
  return [...map.entries()].sort((a, b) => a[0] - b[0]).map(([k, s]) => [k, Math.round(s * 10) / 10]);
}

export function histogramMean(hist: [number, number][]): number | null {
  let s = 0,
    w = 0;
  for (const [v, sec] of hist) {
    s += v * sec;
    w += sec;
  }
  return w > 0 ? s / w : null;
}
