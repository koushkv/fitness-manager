import type { Sport } from "./sports";

/**
 * Time-aligned sample streams. Every array has the same length as `t`.
 * `t` is seconds since the activity start. Missing samples are `null`.
 */
export interface Streams {
  t: number[];
  lat?: (number | null)[];
  lng?: (number | null)[];
  alt?: (number | null)[];
  hr?: (number | null)[];
  cad?: (number | null)[];
  pwr?: (number | null)[];
  /** Cumulative distance in metres reported by the device (if any). */
  dist?: (number | null)[];
  /** Instantaneous speed in m/s reported by the device (if any). */
  spd?: (number | null)[];
  temp?: (number | null)[];
}

export interface ParsedLap {
  startOffsetS: number;
  elapsedS: number;
  timerS?: number | null;
  distanceM?: number | null;
  avgHr?: number | null;
  maxHr?: number | null;
  avgPower?: number | null;
  avgCadence?: number | null;
  calories?: number | null;
}

/** Device-reported totals. Used in preference to recomputed values where they are more accurate. */
export interface DeviceTotals {
  elapsedS?: number | null;
  timerS?: number | null;
  distanceM?: number | null;
  calories?: number | null;
  ascentM?: number | null;
  descentM?: number | null;
  avgHr?: number | null;
  maxHr?: number | null;
}

/** Normalised output of every file parser (GPX, TCX, FIT, Apple Health). */
export interface ParsedActivity {
  sport: Sport;
  name?: string | null;
  /** ISO-8601 UTC start time */
  startTime: string;
  source: "gpx" | "tcx" | "fit" | "apple_health" | "manual";
  sourceFileName?: string | null;
  device?: string | null;
  externalId?: string | null;
  totals?: DeviceTotals;
  laps?: ParsedLap[];
  streams: Streams;
}

export interface Split {
  index: number;
  /** Split distance in metres (last split may be partial). */
  distanceM: number;
  elapsedS: number;
  movingS: number;
  elevDiffM: number | null;
  avgHr: number | null;
  /** Grade-adjusted speed in m/s over the split, if computable. */
  gapSpeed: number | null;
  avgSpeed: number;
}

export interface BestEffort {
  key: string;
  distanceM: number;
  elapsedS: number;
  startOffsetS: number;
}

/** [bpm, seconds] pairs */
export type HrHistogram = [number, number][];
/** [watts bucket start, seconds] pairs, 5 W buckets */
export type PowerHistogram = [number, number][];
/** [durationSec, watts] pairs */
export type PowerCurve = [number, number][];
/** [gradeAdjustedSpeed m/s, avgHr bpm, durationSec] steady-state windows for VO2max estimation */
export type SteadyWindow = [number, number, number];
/** Route fingerprint: 32 [lat,lng] points evenly spaced by distance */
export type Fingerprint = [number, number][];

/** Everything computed from streams that does NOT depend on user settings. */
export interface ActivitySummary {
  elapsedS: number;
  movingS: number;
  distanceM: number;
  elevationGainM: number | null;
  elevationLossM: number | null;
  avgSpeed: number | null;
  maxSpeed: number | null;
  avgHr: number | null;
  maxHr: number | null;
  avgCadence: number | null;
  maxCadence: number | null;
  avgPower: number | null;
  maxPower: number | null;
  normalizedPower: number | null;
  /** Normalized graded speed (m/s) for running (used for rTSS). */
  ngpSpeed: number | null;
  /** Average grade-adjusted speed over moving time (m/s). */
  gapSpeed: number | null;
  avgTemp: number | null;
  hasGps: boolean;
  startLat: number | null;
  startLng: number | null;
  endLat: number | null;
  endLng: number | null;
  polyline: string | null;
  fingerprint: Fingerprint | null;
  hrHistogram: HrHistogram | null;
  powerHistogram: PowerHistogram | null;
  powerCurve: PowerCurve | null;
  steadyWindows: SteadyWindow[] | null;
  /** Aerobic decoupling (Pa:HR / Pw:HR), percent. Positive = HR drifted up relative to output. */
  decouplingPct: number | null;
  /** Efficiency factor: NGP (m/min) / avgHR for runs, NP / avgHR for rides. */
  efficiencyFactor: number | null;
  splitsMetric: Split[] | null;
  splitsImperial: Split[] | null;
  bestEfforts: BestEffort[];
  laps: ParsedLap[] | null;
}
