import { linearRegression, predictionHalfWidth } from "./stats";

const DAY = 86400000;

export interface TimePoint {
  /** epoch ms */
  t: number;
  v: number;
}

export interface TrendProjection {
  /** change per week */
  slopePerWeek: number;
  r2: number;
  n: number;
  current: number;
  /** projected values at +4, +8, +12 weeks with 95% prediction intervals */
  horizon: { weeks: number; value: number; low: number; high: number }[];
  /** whether the slope is distinguishable from zero (|slope| > 2·SE) */
  significant: boolean;
  /** estimated date the target is reached at the current rate, if applicable */
  targetDate: number | null;
  targetReachable: boolean | null;
  fitted: { t: number; v: number }[];
}

/**
 * Linear trend over a window of observations, projected forward.
 * Returns null when there is not enough data (n < minPoints or span < minSpanDays).
 */
export function projectTrend(
  points: TimePoint[],
  opts: { target?: number | null; minPoints?: number; minSpanDays?: number; now?: number } = {},
): TrendProjection | null {
  const { target = null, minPoints = 4, minSpanDays = 14, now = Date.now() } = opts;
  if (points.length < minPoints) return null;
  const sorted = [...points].sort((a, b) => a.t - b.t);
  const span = (sorted[sorted.length - 1].t - sorted[0].t) / DAY;
  if (span < minSpanDays) return null;
  const xs = sorted.map((p) => (p.t - sorted[0].t) / DAY);
  const ys = sorted.map((p) => p.v);
  const reg = linearRegression(xs, ys);
  if (!reg) return null;
  const xNow = (now - sorted[0].t) / DAY;
  const current = reg.intercept + reg.slope * xNow;
  const horizon = [4, 8, 12].map((weeks) => {
    const x = xNow + weeks * 7;
    const value = reg.intercept + reg.slope * x;
    const hw = predictionHalfWidth(reg, x);
    return { weeks, value, low: value - hw, high: value + hw };
  });
  const significant = Math.abs(reg.slope) > 2 * reg.slopeSE;
  let targetDate: number | null = null;
  let targetReachable: boolean | null = null;
  if (target !== null && Number.isFinite(target)) {
    const gap = target - current;
    if (Math.abs(gap) < 1e-9) {
      targetDate = now;
      targetReachable = true;
    } else if (reg.slope !== 0 && Math.sign(gap) === Math.sign(reg.slope) && significant) {
      const days = gap / reg.slope;
      targetReachable = true;
      targetDate = now + days * DAY;
    } else {
      targetReachable = false;
    }
  }
  return {
    slopePerWeek: reg.slope * 7,
    r2: reg.r2,
    n: reg.n,
    current,
    horizon,
    significant,
    targetDate,
    targetReachable,
    fitted: [
      { t: sorted[0].t, v: reg.intercept },
      { t: now, v: current },
    ],
  };
}

/**
 * Trend weight via exponential smoothing of daily weigh-ins (Hacker's Diet,
 * J. Walker: 10% smoothing). Days without a weigh-in carry the trend forward.
 */
export function trendWeights(entries: { date: string; weight: number }[]): { date: string; weight: number; trend: number }[] {
  const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date));
  const out: { date: string; weight: number; trend: number }[] = [];
  let trend: number | null = null;
  let prevDate: string | null = null;
  for (const e of sorted) {
    if (trend === null) trend = e.weight;
    else {
      const gapDays = prevDate ? Math.max(1, Math.round((Date.parse(e.date) - Date.parse(prevDate)) / DAY)) : 1;
      // equivalent smoothing across skipped days
      const alpha = 1 - Math.pow(0.9, gapDays);
      trend = trend + alpha * (e.weight - trend);
    }
    out.push({ date: e.date, weight: e.weight, trend });
    prevDate = e.date;
  }
  return out;
}

/** Approximate energy density of body-mass change (kcal per kg); a widely used approximation (≈3500 kcal/lb). */
export const KCAL_PER_KG = 7700;
