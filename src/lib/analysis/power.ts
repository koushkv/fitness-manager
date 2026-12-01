export const POWER_CURVE_DURATIONS = [
  1, 5, 10, 15, 30, 60, 120, 180, 300, 480, 600, 1200, 1800, 2700, 3600, 5400, 7200, 10800, 14400,
];

/** Rolling mean over `window` samples of a 1 Hz series. Returns array of length n - window + 1. */
export function rollingMean(series: number[], window: number): number[] {
  if (series.length < window) return [];
  const out: number[] = [];
  let s = 0;
  for (let i = 0; i < series.length; i++) {
    s += series[i];
    if (i >= window) s -= series[i - window];
    if (i >= window - 1) out.push(s / window);
  }
  return out;
}

/**
 * Normalized Power (Coggan): 30 s rolling average, raised to the 4th power,
 * averaged, then 4th root. Input: 1 Hz power values (paused time removed).
 */
export function normalizedPower(series1Hz: number[]): number | null {
  const r = rollingMean(series1Hz, 30);
  if (!r.length) return null;
  let s = 0;
  for (const v of r) s += v ** 4;
  return (s / r.length) ** 0.25;
}

/** Best mean power for each standard duration (1 Hz, zero-filled pauses → never overestimates). */
export function powerCurve(series1Hz: number[]): [number, number][] {
  const n = series1Hz.length;
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + series1Hz[i];
  const out: [number, number][] = [];
  for (const d of POWER_CURVE_DURATIONS) {
    if (d > n) break;
    let best = 0;
    for (let i = d; i <= n; i++) {
      const m = prefix[i] - prefix[i - d];
      if (m > best) best = m;
    }
    out.push([d, Math.round((best / d) * 10) / 10]);
  }
  return out;
}

/** TSS = (s × NP × IF) / (FTP × 3600) × 100 */
export function tss(movingS: number, np: number, ftp: number): number {
  const intensity = np / ftp;
  return ((movingS * np * intensity) / (ftp * 3600)) * 100;
}

/**
 * Estimate FTP from the power curve as 95% of best 20-minute power
 * (Allen & Coggan, "Training and Racing with a Power Meter").
 */
export function ftpFromCurve(curve: [number, number][]): number | null {
  const p20 = curve.find(([d]) => d === 1200)?.[1];
  return p20 ? Math.round(p20 * 0.95) : null;
}
