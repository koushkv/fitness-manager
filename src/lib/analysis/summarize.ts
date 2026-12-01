import type {
  ActivitySummary,
  BestEffort,
  ParsedActivity,
  Split,
  SteadyWindow,
  Streams,
} from "./types";
import { type Sport, maxPlausibleSpeed, movingSpeedThreshold, sportFamily } from "./sports";
import {
  encodePolyline,
  haversine,
  isValidLatLng,
  resampleByDistance,
  simplify,
} from "./geo";
import { gapFactor } from "./gap";
import { buildHistogram } from "./hr";
import { normalizedPower, powerCurve, rollingMean } from "./power";

export const RUN_BEST_EFFORTS: { key: string; label: string; distanceM: number }[] = [
  { key: "400m", label: "400m", distanceM: 400 },
  { key: "half_mile", label: "1/2 mile", distanceM: 804.672 },
  { key: "1k", label: "1K", distanceM: 1000 },
  { key: "1mile", label: "1 mile", distanceM: 1609.344 },
  { key: "2mile", label: "2 mile", distanceM: 3218.688 },
  { key: "5k", label: "5K", distanceM: 5000 },
  { key: "10k", label: "10K", distanceM: 10000 },
  { key: "15k", label: "15K", distanceM: 15000 },
  { key: "10mile", label: "10 mile", distanceM: 16093.44 },
  { key: "20k", label: "20K", distanceM: 20000 },
  { key: "half_marathon", label: "Half Marathon", distanceM: 21097.5 },
  { key: "30k", label: "30K", distanceM: 30000 },
  { key: "marathon", label: "Marathon", distanceM: 42195 },
  { key: "50k", label: "50K", distanceM: 50000 },
];

export const RIDE_BEST_EFFORTS: { key: string; label: string; distanceM: number }[] = [
  { key: "ride_10k", label: "10K", distanceM: 10000 },
  { key: "ride_20k", label: "20K", distanceM: 20000 },
  { key: "ride_40k", label: "40K", distanceM: 40000 },
  { key: "ride_50k", label: "50K", distanceM: 50000 },
  { key: "ride_80k", label: "80K", distanceM: 80000 },
  { key: "ride_100k", label: "100K", distanceM: 100000 },
  { key: "ride_160k", label: "100 mile", distanceM: 160934.4 },
];

export function bestEffortLabel(key: string): string {
  return (
    RUN_BEST_EFFORTS.find((e) => e.key === key)?.label ??
    RIDE_BEST_EFFORTS.find((e) => e.key === key)?.label ??
    key
  );
}

const GAP_SECONDS = 10; // sampling gaps longer than this are treated as pauses in 1 Hz analyses

type Num = number | null | undefined;
const isNum = (v: Num): v is number => typeof v === "number" && Number.isFinite(v);

/** Remove out-of-order samples and physiologically impossible values. */
export function sanitizeStreams(s: Streams): Streams {
  const n = s.t.length;
  const keep: number[] = [];
  let lastT = -Infinity;
  for (let i = 0; i < n; i++) {
    const t = s.t[i];
    if (!Number.isFinite(t) || t <= lastT) continue;
    keep.push(i);
    lastT = t;
  }
  const pick = <T,>(arr: T[] | undefined, valid: (v: T) => boolean): (T | null)[] | undefined => {
    if (!arr || arr.length !== n) return undefined;
    let any = false;
    const out = keep.map((i) => {
      const v = arr[i];
      if (v === null || v === undefined || !valid(v)) return null;
      any = true;
      return v;
    });
    return any ? out : undefined;
  };
  const t0 = keep.length ? s.t[keep[0]] : 0;
  const out: Streams = { t: keep.map((i) => s.t[i] - t0) };
  const lat = pick(s.lat, (v) => isNum(v) && Math.abs(v as number) <= 90);
  const lng = pick(s.lng, (v) => isNum(v) && Math.abs(v as number) <= 180);
  if (lat && lng) {
    // drop (0,0) "null island" fixes
    for (let i = 0; i < lat.length; i++) {
      if (!isValidLatLng(lat[i], lng[i])) {
        lat[i] = null;
        lng[i] = null;
      }
    }
    if (lat.some((v) => v !== null)) {
      out.lat = lat as (number | null)[];
      out.lng = lng as (number | null)[];
    }
  }
  out.alt = pick(s.alt, (v) => isNum(v) && (v as number) > -500 && (v as number) < 9000) as Streams["alt"];
  out.hr = pick(s.hr, (v) => isNum(v) && (v as number) >= 25 && (v as number) <= 250) as Streams["hr"];
  out.cad = pick(s.cad, (v) => isNum(v) && (v as number) >= 0 && (v as number) < 300) as Streams["cad"];
  out.pwr = pick(s.pwr, (v) => isNum(v) && (v as number) >= 0 && (v as number) <= 3000) as Streams["pwr"];
  out.dist = pick(s.dist, (v) => isNum(v) && (v as number) >= 0) as Streams["dist"];
  out.spd = pick(s.spd, (v) => isNum(v) && (v as number) >= 0 && (v as number) < 60) as Streams["spd"];
  out.temp = pick(s.temp, (v) => isNum(v) && (v as number) > -60 && (v as number) < 70) as Streams["temp"];
  for (const k of Object.keys(out) as (keyof Streams)[]) if (out[k] === undefined) delete out[k];
  return out;
}

/** Forward/backward fill then linear interpolate interior nulls. */
function fillLinear(t: number[], v: (number | null)[]): number[] {
  const n = v.length;
  const out = new Array<number>(n);
  let prevIdx = -1;
  for (let i = 0; i < n; i++) {
    if (v[i] !== null) {
      if (prevIdx === -1) {
        for (let j = 0; j < i; j++) out[j] = v[i]!;
      } else if (i - prevIdx > 1) {
        const a = v[prevIdx]!;
        const b = v[i]!;
        const ta = t[prevIdx];
        const tb = t[i];
        for (let j = prevIdx + 1; j < i; j++) out[j] = a + ((b - a) * (t[j] - ta)) / (tb - ta || 1);
      }
      out[i] = v[i]!;
      prevIdx = i;
    }
  }
  if (prevIdx === -1) return new Array(n).fill(0);
  for (let j = prevIdx + 1; j < n; j++) out[j] = v[prevIdx]!;
  return out;
}

/** Cumulative distance from GPS, rejecting implausible jumps. */
function gpsDistance(s: Streams, sport: Sport): number[] {
  const n = s.t.length;
  const d = new Array<number>(n).fill(0);
  const maxV = maxPlausibleSpeed(sport);
  // Rows without an accepted position fix (HR-only samples merged into the track,
  // or rejected glitches) get distance interpolated by time afterwards.
  const known: (number | null)[] = new Array(n).fill(null);
  let lastIdx = -1;
  let rejected = 0;
  let total = 0;
  for (let i = 0; i < n; i++) {
    d[i] = total;
    const la = s.lat?.[i];
    const ln = s.lng?.[i];
    if (!isNum(la) || !isNum(ln)) continue;
    if (lastIdx >= 0) {
      const seg = haversine(s.lat![lastIdx]!, s.lng![lastIdx]!, la, ln);
      const dt = s.t[i] - s.t[lastIdx];
      if (dt > 0 && seg / dt > maxV) {
        // glitch: skip this point and keep the anchor. If many consecutive points are
        // rejected, the anchor itself was the bad fix – re-anchor without adding distance.
        if (++rejected < 5) continue;
      } else total += seg;
    }
    rejected = 0;
    d[i] = total;
    known[i] = total;
    lastIdx = i;
  }
  if (lastIdx === -1) return d;
  const filled = fillLinear(s.t, known);
  for (let i = 1; i < n; i++) if (filled[i] < filled[i - 1]) filled[i] = filled[i - 1];
  return filled;
}

function deviceDistance(s: Streams): number[] | null {
  if (!s.dist) return null;
  const nonNull = s.dist.filter((v) => v !== null).length;
  if (nonNull < s.t.length * 0.5) return null;
  const filled = fillLinear(s.t, s.dist);
  for (let i = 1; i < filled.length; i++) if (filled[i] < filled[i - 1]) filled[i] = filled[i - 1];
  if (filled[filled.length - 1] <= 0) return null;
  return filled;
}

/** Centered moving average over ±half samples. */
function smooth(v: number[], half: number): number[] {
  const n = v.length;
  const out = new Array<number>(n);
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + v[i];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - half);
    const b = Math.min(n - 1, i + half);
    out[i] = (prefix[b + 1] - prefix[a]) / (b - a + 1);
  }
  return out;
}

/** Elevation gain/loss with a dead-band (hysteresis) threshold to reject sensor noise. */
export function elevationGainLoss(alt: number[], threshold = 2): { gain: number; loss: number } {
  if (alt.length < 2) return { gain: 0, loss: 0 };
  let anchor = alt[0];
  let gain = 0;
  let loss = 0;
  for (let i = 1; i < alt.length; i++) {
    const a = alt[i];
    if (a - anchor >= threshold) {
      gain += a - anchor;
      anchor = a;
    } else if (anchor - a >= threshold) {
      loss += anchor - a;
      anchor = a;
    }
  }
  return { gain, loss };
}

/** Interpolate y at x given ascending xs (binary search). */
function interpAt(xs: number[], ys: number[], x: number): number {
  const n = xs.length;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[n - 1]) return ys[n - 1];
  let lo = 0,
    hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid;
    else hi = mid;
  }
  const dx = xs[hi] - xs[lo];
  return dx > 0 ? ys[lo] + ((ys[hi] - ys[lo]) * (x - xs[lo])) / dx : ys[lo];
}

/** Grade per sample from altitude vs distance over a ±halfWindow (m) span. */
function gradeStream(dist: number[], alt: number[], halfWindow = 25): number[] {
  const n = dist.length;
  const out = new Array<number>(n).fill(0);
  const total = dist[n - 1];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, dist[i] - halfWindow);
    const b = Math.min(total, dist[i] + halfWindow);
    if (b - a < 10) continue;
    out[i] = (interpAt(dist, alt, b) - interpAt(dist, alt, a)) / (b - a);
  }
  return out;
}

/** Time-weighted average of a stream over intervals where `include(i)` is true. */
function weightedAvg(t: number[], v: (number | null)[] | undefined, include?: (i: number) => boolean) {
  if (!v) return null;
  let s = 0,
    w = 0;
  for (let i = 1; i < t.length; i++) {
    const x = v[i];
    if (x === null || x === undefined) continue;
    if (include && !include(i)) continue;
    const dt = t[i] - t[i - 1];
    if (dt <= 0 || dt > 30) continue;
    s += x * dt;
    w += dt;
  }
  return w > 0 ? s / w : null;
}

/** Largest value of a 3-sample rolling median (robust to single-sample spikes). */
function robustMax(v: (number | null)[] | undefined): number | null {
  if (!v) return null;
  let best: number | null = null;
  for (let i = 1; i < v.length - 1; i++) {
    const a = v[i - 1],
      b = v[i],
      c = v[i + 1];
    if (a === null || b === null || c === null) continue;
    const m = Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
    if (best === null || m > best) best = m;
  }
  if (best === null) {
    for (const x of v) if (x !== null && (best === null || x > best)) best = x;
  }
  return best;
}

interface OneHz {
  /** cumulative distance (m) at each second */
  d: number[];
  moving: boolean[];
  hr: (number | null)[];
  pwr: number[];
  pwrValid: boolean[];
  grade: number[];
  hasPower: boolean;
}

/** Resample to 1 Hz. Sampling gaps > GAP_SECONDS are flagged non-moving (pause). */
function resample1Hz(
  t: number[],
  dist: number[],
  movingInterval: boolean[],
  hr: (number | null)[] | undefined,
  pwr: (number | null)[] | undefined,
  grade: number[] | null,
): OneHz {
  const T = Math.floor(t[t.length - 1]);
  const d: number[] = [];
  const moving: boolean[] = [];
  const hrOut: (number | null)[] = [];
  const pwrOut: number[] = [];
  const pwrValid: boolean[] = [];
  const gr: number[] = [];
  let k = 1;
  for (let s = 0; s <= T; s++) {
    while (k < t.length - 1 && t[k] < s) k++;
    const t0 = t[k - 1] ?? 0;
    const t1 = t[k] ?? t0;
    const dt = t1 - t0;
    const f = dt > 0 ? Math.min(1, Math.max(0, (s - t0) / dt)) : 0;
    const gap = dt > GAP_SECONDS;
    d.push(dist[k - 1] + (dist[k] - dist[k - 1]) * f);
    moving.push(!gap && movingInterval[k]);
    if (hr && !gap) {
      const a = hr[k - 1],
        b = hr[k];
      hrOut.push(a !== null && b !== null ? a + (b - a) * f : (a ?? b ?? null));
    } else hrOut.push(null);
    if (pwr && !gap) {
      const p = pwr[k] ?? pwr[k - 1];
      pwrOut.push(p ?? 0);
      pwrValid.push(true);
    } else {
      pwrOut.push(0);
      pwrValid.push(false);
    }
    gr.push(grade ? grade[k - 1] + (grade[k] - grade[k - 1]) * f : 0);
  }
  return { d, moving, hr: hrOut, pwr: pwrOut, pwrValid, grade: gr, hasPower: !!pwr };
}

/** Fastest elapsed time to cover each target distance (two-pointer with interpolation). */
export function computeBestEfforts(
  t: number[],
  dist: number[],
  targets: { key: string; distanceM: number }[],
): BestEffort[] {
  const total = dist[dist.length - 1] ?? 0;
  const out: BestEffort[] = [];
  for (const target of targets) {
    if (total < target.distanceM) continue;
    let best = Infinity;
    let bestStart = 0;
    let j = 0;
    for (let i = 1; i < dist.length; i++) {
      // advance j so that dist[i] - dist[j+1] >= target (largest valid start)
      while (j + 1 < i && dist[i] - dist[j + 1] >= target.distanceM) j++;
      if (dist[i] - dist[j] < target.distanceM) continue;
      // interpolate the exact start point between j and j+1
      const need = dist[i] - target.distanceM;
      const dj = dist[j];
      const dj1 = dist[j + 1];
      const f = dj1 > dj ? (need - dj) / (dj1 - dj) : 0;
      const startT = t[j] + (t[j + 1] - t[j]) * Math.max(0, Math.min(1, f));
      const elapsed = t[i] - startT;
      if (elapsed > 0 && elapsed < best) {
        best = elapsed;
        bestStart = startT;
      }
    }
    if (Number.isFinite(best)) {
      out.push({
        key: target.key,
        distanceM: target.distanceM,
        elapsedS: Math.round(best * 10) / 10,
        startOffsetS: Math.round(bestStart),
      });
    }
  }
  return out;
}

function computeSplits(
  t: number[],
  dist: number[],
  movingInterval: boolean[],
  alt: number[] | null,
  hr: (number | null)[] | undefined,
  gapF: number[] | null,
  splitM: number,
): Split[] {
  const splits: Split[] = [];
  const total = dist[dist.length - 1];
  if (!(total > 0)) return splits;
  let boundary = splitM;
  let startT = t[0];
  let startAlt = alt ? alt[0] : null;
  let startD = 0;
  let moving = 0;
  let hrSum = 0,
    hrW = 0;
  let gapDist = 0;
  const push = (endT: number, endD: number, endAlt: number | null) => {
    const distanceM = endD - startD;
    if (distanceM < 1) return;
    splits.push({
      index: splits.length + 1,
      distanceM: Math.round(distanceM * 10) / 10,
      elapsedS: Math.round(endT - startT),
      movingS: Math.round(moving),
      elevDiffM: startAlt !== null && endAlt !== null ? Math.round((endAlt - startAlt) * 10) / 10 : null,
      avgHr: hrW > 0 ? Math.round(hrSum / hrW) : null,
      gapSpeed: gapF && moving > 0 ? gapDist / moving : null,
      avgSpeed: moving > 0 ? distanceM / moving : 0,
    });
  };
  for (let i = 1; i < t.length; i++) {
    const d0 = dist[i - 1];
    const d1 = dist[i];
    const dt = t[i] - t[i - 1];
    let segStartD = d0;
    let segStartT = t[i - 1];
    while (d1 >= boundary && boundary > segStartD) {
      // portion of the interval before the boundary
      const f = (boundary - d0) / (d1 - d0);
      const bt = t[i - 1] + dt * f;
      const partDt = bt - segStartT;
      if (movingInterval[i]) {
        moving += partDt;
        if (gapF) gapDist += (boundary - segStartD) * gapF[i];
      }
      const h = hr?.[i];
      if (h !== null && h !== undefined && dt <= 30) {
        hrSum += h * partDt;
        hrW += partDt;
      }
      const bAlt = alt ? alt[i - 1] + (alt[i] - alt[i - 1]) * f : null;
      push(bt, boundary, bAlt);
      startT = bt;
      startD = boundary;
      startAlt = bAlt;
      moving = 0;
      hrSum = 0;
      hrW = 0;
      gapDist = 0;
      segStartD = boundary;
      segStartT = bt;
      boundary += splitM;
    }
    const restDt = t[i] - segStartT;
    if (movingInterval[i]) {
      moving += restDt;
      if (gapF) gapDist += (d1 - segStartD) * gapF[i];
    }
    const h = hr?.[i];
    if (h !== null && h !== undefined && dt <= 30) {
      hrSum += h * restDt;
      hrW += restDt;
    }
  }
  const lastI = t.length - 1;
  if (total - startD >= Math.min(50, splitM * 0.05)) push(t[lastI], total, alt ? alt[lastI] : null);
  return splits;
}

/**
 * Turn a parsed activity into all derived, settings-independent metrics.
 * Settings-dependent values (zones, TRIMP, calories, TSS) are derived later from
 * the stored histograms / NP / NGP so they update when the user edits settings.
 */
export function summarize(parsed: ParsedActivity): { summary: ActivitySummary; streams: Streams } {
  const sport = parsed.sport;
  const family = sportFamily(sport);
  const totals = parsed.totals ?? {};
  const s = sanitizeStreams(parsed.streams);
  const t = s.t;
  const n = t.length;

  const empty: ActivitySummary = {
    elapsedS: Math.round(totals.elapsedS ?? totals.timerS ?? 0),
    movingS: Math.round(totals.timerS ?? totals.elapsedS ?? 0),
    distanceM: totals.distanceM ?? 0,
    elevationGainM: totals.ascentM ?? null,
    elevationLossM: totals.descentM ?? null,
    avgSpeed: null,
    maxSpeed: null,
    avgHr: totals.avgHr ?? null,
    maxHr: totals.maxHr ?? null,
    avgCadence: null,
    maxCadence: null,
    avgPower: null,
    maxPower: null,
    normalizedPower: null,
    ngpSpeed: null,
    gapSpeed: null,
    avgTemp: null,
    hasGps: false,
    startLat: null,
    startLng: null,
    endLat: null,
    endLng: null,
    polyline: null,
    fingerprint: null,
    hrHistogram: null,
    powerHistogram: null,
    powerCurve: null,
    steadyWindows: null,
    decouplingPct: null,
    efficiencyFactor: null,
    splitsMetric: null,
    splitsImperial: null,
    bestEfforts: [],
    laps: parsed.laps?.length ? parsed.laps : null,
  };
  if (n < 2) {
    if (empty.distanceM > 0 && empty.movingS > 0) empty.avgSpeed = empty.distanceM / empty.movingS;
    return { summary: empty, streams: s };
  }

  // ---- distance -------------------------------------------------------------
  const hasGps = !!(s.lat && s.lng);
  let dist = deviceDistance(s);
  let distFromGps = false;
  if (!dist && hasGps) {
    dist = gpsDistance(s, sport);
    distFromGps = true;
  }
  if (dist && distFromGps && totals.distanceM && dist[n - 1] > 0) {
    // GPS jitter inflates distance; align with the device total when they broadly agree.
    const ratio = totals.distanceM / dist[n - 1];
    if (ratio > 0.85 && ratio < 1.15) dist = dist.map((x) => x * ratio);
  }
  const hasDistance = !!dist && dist[n - 1] > 0;
  const d = hasDistance ? dist! : new Array<number>(n).fill(0);

  // ---- moving ---------------------------------------------------------------
  const thr = movingSpeedThreshold(sport);
  const movingInterval: boolean[] = new Array(n).fill(false);
  let movingS = 0;
  for (let i = 1; i < n; i++) {
    const dt = t[i] - t[i - 1];
    if (dt <= 0) continue;
    let m: boolean;
    if (hasDistance) {
      const v = (d[i] - d[i - 1]) / dt;
      m = v >= thr && dt <= 300;
    } else {
      // indoor / no distance: sampling gaps represent pauses
      const p = s.pwr?.[i];
      const c = s.cad?.[i];
      const stoppedByPower = s.pwr && p === 0 && (c === null || c === 0 || c === undefined);
      m = dt <= GAP_SECONDS && !stoppedByPower;
    }
    movingInterval[i] = m;
    if (m) movingS += dt;
  }
  const elapsedS = t[n - 1];
  // Without distance, sample spacing says little about pauses; trust the device timer when present.
  if (!hasDistance && totals.timerS && totals.timerS > 0) movingS = totals.timerS;
  // Strava-like behaviour: if device timer is clearly lower than our moving time, trust device.
  if (totals.timerS && totals.timerS > 0 && movingS > totals.timerS * 1.02) movingS = totals.timerS;

  const distanceM = hasDistance ? d[n - 1] : (totals.distanceM ?? 0);

  // ---- altitude, grade, GAP -------------------------------------------------
  let altSmooth: number[] | null = null;
  let gain: number | null = totals.ascentM ?? null;
  let loss: number | null = totals.descentM ?? null;
  if (s.alt) {
    const filled = fillLinear(t, s.alt);
    altSmooth = smooth(filled, 2);
    const gl = elevationGainLoss(altSmooth, 2);
    if (gain === null) gain = gl.gain;
    if (loss === null) loss = gl.loss;
  }
  const grade = hasDistance && altSmooth ? gradeStream(d, altSmooth) : null;
  const gapApplies = family === "run" || family === "foot";
  const gapF = gapApplies && hasDistance ? (grade ? grade.map((g) => gapFactor(g)) : new Array(n).fill(1)) : null;

  // ---- speeds ----------------------------------------------------------------
  let avgSpeed: number | null = null;
  let maxSpeed: number | null = null;
  if (hasDistance && movingS > 0) {
    avgSpeed = distanceM / movingS;
    if (s.spd) {
      const sm = smooth(fillLinear(t, s.spd), 2);
      let best = 0;
      for (const v of sm) if (v > best && v <= maxPlausibleSpeed(sport)) best = v;
      maxSpeed = best || null;
    } else {
      // speed over ~5 s windows to suppress GPS noise
      let best = 0;
      let j = 0;
      for (let i = 1; i < n; i++) {
        while (j < i && t[i] - t[j] > 5) j++;
        const span = t[i] - t[j];
        if (span >= 3) {
          const v = (d[i] - d[j]) / span;
          if (v > best && v <= maxPlausibleSpeed(sport)) best = v;
        }
      }
      maxSpeed = best || null;
    }
  }

  // ---- heart rate, cadence, power -------------------------------------------
  const avgHr = weightedAvg(t, s.hr) ?? totals.avgHr ?? null;
  const maxHr = totals.maxHr ?? robustMax(s.hr);
  const hrHistogram = s.hr ? buildHistogram(t, s.hr) : null;
  const cadMoving = (i: number) => movingInterval[i] && (s.cad?.[i] ?? 0) > 0;
  const avgCadence = s.cad ? weightedAvg(t, s.cad, hasDistance ? cadMoving : (i) => (s.cad?.[i] ?? 0) > 0) : null;
  const maxCadence = s.cad ? robustMax(s.cad) : null;
  const avgTemp = weightedAvg(t, s.temp);

  const hz = resample1Hz(t, d, movingInterval, s.hr, s.pwr, grade);

  let avgPower: number | null = null;
  let maxPower: number | null = null;
  let np: number | null = null;
  let curve: [number, number][] | null = null;
  let powerHistogram: [number, number][] | null = null;
  if (s.pwr) {
    const valid = hz.pwr.filter((_, i) => hz.pwrValid[i]);
    if (valid.length > 0) {
      avgPower = valid.reduce((a, b) => a + b, 0) / valid.length;
      np = normalizedPower(valid);
      curve = powerCurve(hz.pwr);
    }
    maxPower = robustMax(s.pwr);
    powerHistogram = buildHistogram(t, s.pwr, 5);
  }

  // ---- grade adjusted & normalized graded speed -----------------------------
  let gapSpeed: number | null = null;
  let ngpSpeed: number | null = null;
  if (gapF && movingS > 0) {
    let eq = 0;
    for (let i = 1; i < n; i++) if (movingInterval[i]) eq += (d[i] - d[i - 1]) * gapF[i];
    gapSpeed = eq / movingS;
    const series: number[] = [];
    for (let k = 0; k + 1 < hz.d.length; k++) {
      if (!hz.moving[k + 1]) continue;
      series.push((hz.d[k + 1] - hz.d[k]) * gapFactor(hz.grade[k]));
    }
    const r = rollingMean(series, 30);
    if (r.length) ngpSpeed = (r.reduce((a, v) => a + v ** 4, 0) / r.length) ** 0.25;
  }

  // ---- steady-state windows for VO2max (running only) ------------------------
  let steadyWindows: SteadyWindow[] | null = null;
  if (family === "run" && s.hr && hasDistance) {
    steadyWindows = [];
    const W = 60;
    for (let start = 300; start + W < hz.d.length; start += W) {
      let ok = true;
      const speeds: number[] = [];
      let hrSum = 0;
      for (let k = start; k < start + W; k++) {
        if (!hz.moving[k + 1] || hz.hr[k] === null || Math.abs(hz.grade[k]) > 0.05) {
          ok = false;
          break;
        }
        speeds.push((hz.d[k + 1] - hz.d[k]) * gapFactor(hz.grade[k]));
        hrSum += hz.hr[k]!;
      }
      if (!ok) continue;
      const sm = rollingMean(speeds, 10);
      const mu = sm.reduce((a, b) => a + b, 0) / sm.length;
      const cv = Math.sqrt(sm.reduce((a, b) => a + (b - mu) ** 2, 0) / sm.length) / mu;
      if (mu < 1.8 || cv > 0.08) continue;
      steadyWindows.push([Math.round(mu * 1000) / 1000, Math.round((hrSum / W) * 10) / 10, W]);
    }
    if (!steadyWindows.length) steadyWindows = null;
  }

  // ---- aerobic decoupling & efficiency factor --------------------------------
  let decouplingPct: number | null = null;
  let efficiencyFactor: number | null = null;
  const useRunOutput = gapApplies && hasDistance;
  const useRideOutput = family === "ride" && hz.hasPower;
  if ((useRunOutput || useRideOutput) && s.hr) {
    const out: number[] = [];
    const hrs: number[] = [];
    for (let k = 0; k + 1 < hz.d.length; k++) {
      if (!hz.moving[k + 1] || hz.hr[k] === null) continue;
      out.push(useRideOutput ? hz.pwr[k] : (hz.d[k + 1] - hz.d[k]) * gapFactor(hz.grade[k]));
      hrs.push(hz.hr[k]!);
    }
    if (out.length >= 1200) {
      const half = out.length >> 1;
      const ef = (a: number, b: number) => {
        let o = 0,
          h = 0;
        for (let i = a; i < b; i++) {
          o += out[i];
          h += hrs[i];
        }
        return o / h;
      };
      const ef1 = ef(0, half);
      const ef2 = ef(half, out.length);
      if (ef1 > 0) decouplingPct = Math.round(((ef1 - ef2) / ef1) * 1000) / 10;
    }
    if (avgHr) {
      if (useRideOutput && np) efficiencyFactor = Math.round((np / avgHr) * 1000) / 1000;
      else if (useRunOutput && ngpSpeed) efficiencyFactor = Math.round(((ngpSpeed * 60) / avgHr) * 1000) / 1000;
    }
  }

  // ---- splits & best efforts -------------------------------------------------
  let splitsMetric: Split[] | null = null;
  let splitsImperial: Split[] | null = null;
  let bestEfforts: BestEffort[] = [];
  if (hasDistance && (family === "run" || family === "foot" || family === "ride" || family === "swim")) {
    const splitBase = family === "swim" ? 100 : 1000;
    splitsMetric = computeSplits(t, d, movingInterval, altSmooth, s.hr, gapF, splitBase);
    splitsImperial = computeSplits(
      t,
      d,
      movingInterval,
      altSmooth,
      s.hr,
      gapF,
      family === "swim" ? 91.44 : 1609.344,
    );
    if (family === "run") bestEfforts = computeBestEfforts(t, d, RUN_BEST_EFFORTS);
    else if (family === "ride") bestEfforts = computeBestEfforts(t, d, RIDE_BEST_EFFORTS);
  }

  // ---- route ------------------------------------------------------------------
  let polyline: string | null = null;
  let fingerprint: [number, number][] | null = null;
  let startLat: number | null = null,
    startLng: number | null = null,
    endLat: number | null = null,
    endLng: number | null = null;
  if (hasGps) {
    const pts: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const la = s.lat![i];
      const ln = s.lng![i];
      if (la !== null && ln !== null) pts.push([la, ln]);
    }
    if (pts.length >= 2) {
      const simple = simplify(pts, 4);
      polyline = encodePolyline(simple);
      fingerprint = resampleByDistance(simple, 32).map(([a, b]) => [
        Math.round(a * 1e5) / 1e5,
        Math.round(b * 1e5) / 1e5,
      ]);
      [startLat, startLng] = pts[0];
      [endLat, endLng] = pts[pts.length - 1];
    }
  }

  const summary: ActivitySummary = {
    elapsedS: Math.round(elapsedS),
    movingS: Math.round(movingS),
    distanceM: Math.round(distanceM * 10) / 10,
    elevationGainM: gain !== null ? Math.round(gain * 10) / 10 : null,
    elevationLossM: loss !== null ? Math.round(loss * 10) / 10 : null,
    avgSpeed,
    maxSpeed,
    avgHr: avgHr !== null ? Math.round(avgHr * 10) / 10 : null,
    maxHr: maxHr !== null ? Math.round(maxHr) : null,
    avgCadence: avgCadence !== null ? Math.round(avgCadence * 10) / 10 : null,
    maxCadence: maxCadence !== null ? Math.round(maxCadence) : null,
    avgPower: avgPower !== null ? Math.round(avgPower * 10) / 10 : null,
    maxPower: maxPower !== null ? Math.round(maxPower) : null,
    normalizedPower: np !== null ? Math.round(np * 10) / 10 : null,
    ngpSpeed,
    gapSpeed,
    avgTemp: avgTemp !== null ? Math.round(avgTemp * 10) / 10 : null,
    hasGps: polyline !== null,
    startLat,
    startLng,
    endLat,
    endLng,
    polyline,
    fingerprint,
    hrHistogram: hrHistogram?.length ? hrHistogram : null,
    powerHistogram: powerHistogram?.length ? powerHistogram : null,
    powerCurve: curve?.length ? curve : null,
    steadyWindows,
    decouplingPct,
    efficiencyFactor,
    splitsMetric: splitsMetric?.length ? splitsMetric : null,
    splitsImperial: splitsImperial?.length ? splitsImperial : null,
    bestEfforts,
    laps: parsed.laps?.length ? parsed.laps : null,
  };
  // Persist the cleaned distance so charts/segments use the same numbers as the summary.
  const outStreams: Streams = { ...s };
  if (hasDistance) outStreams.dist = d.map((x) => Math.round(x * 10) / 10);
  return { summary, streams: outStreams };
}
