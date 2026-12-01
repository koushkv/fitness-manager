import { Unzip, UnzipInflate, type UnzipFile } from "fflate";
import type { ParsedActivity, Streams } from "@/lib/analysis/types";
import type { Sport } from "@/lib/analysis/sports";
import { XmlScanner, scanXml } from "./xml";

/**
 * Streaming importer for the Apple Health "Export All Health Data" archive
 * (export.zip → apple_health_export/export.xml + workout-routes/*.gpx).
 * Runs entirely in the browser; nothing is uploaded until parsing finishes.
 */

export interface DailyHealth {
  date: string;
  weightKg?: number;
  bodyFatPct?: number;
  restingHr?: number;
  hrvMs?: number;
  sleepHours?: number;
  caloriesIn?: number;
  vo2maxReported?: number;
}

export interface HealthProfile {
  birthDate?: string;
  sex?: "male" | "female";
  heightCm?: number;
}

export interface HealthImportResult {
  workouts: ParsedActivity[];
  daily: DailyHealth[];
  profile: HealthProfile;
  counts: Record<string, number>;
}

/** Growable typed series of (start, end, value) samples. */
class Series {
  start = new Float64Array(1024);
  end = new Float64Array(1024);
  val = new Float32Array(1024);
  n = 0;
  push(s: number, e: number, v: number) {
    if (this.n === this.start.length) {
      const grow = <T extends Float64Array | Float32Array>(a: T, C: new (n: number) => T) => {
        const b = new C(a.length * 2);
        b.set(a);
        return b;
      };
      this.start = grow(this.start, Float64Array);
      this.end = grow(this.end, Float64Array);
      this.val = grow(this.val, Float32Array);
    }
    this.start[this.n] = s;
    this.end[this.n] = e;
    this.val[this.n] = v;
    this.n++;
  }
  /** Sorted index by start time (computed once). */
  private order: Uint32Array | null = null;
  sorted(): Uint32Array {
    if (this.order) return this.order;
    const idx = new Uint32Array(this.n);
    for (let i = 0; i < this.n; i++) idx[i] = i;
    const st = this.start;
    idx.sort((a, b) => st[a] - st[b]);
    this.order = idx;
    return idx;
  }
  /** indices (sorted) of samples whose start lies within [a, b] */
  range(a: number, b: number): number[] {
    const idx = this.sorted();
    let lo = 0,
      hi = idx.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.start[idx[mid]] < a) lo = mid + 1;
      else hi = mid;
    }
    const out: number[] = [];
    for (let k = lo; k < idx.length && this.start[idx[k]] <= b; k++) out.push(idx[k]);
    return out;
  }
}

/** "2024-01-01 07:00:00 -0800" → epoch ms */
export function parseHealthDate(s: string | undefined): number {
  if (!s || s.length < 19) return NaN;
  const iso = `${s.slice(0, 10)}T${s.slice(11, 19)}${s.length >= 25 ? `${s.slice(20, 23)}:${s.slice(23, 25)}` : "Z"}`;
  return Date.parse(iso);
}

const WORKOUT_TYPES: Record<string, Sport> = {
  Running: "run",
  Cycling: "ride",
  Walking: "walk",
  Hiking: "hike",
  Swimming: "swim",
  Rowing: "row",
  Elliptical: "elliptical",
  StairClimbing: "stair",
  Stairs: "stair",
  TraditionalStrengthTraining: "strength",
  FunctionalStrengthTraining: "strength",
  HighIntensityIntervalTraining: "hiit",
  CrossTraining: "crossfit",
  MixedCardio: "workout",
  CoreTraining: "workout",
  Yoga: "yoga",
  Pilates: "pilates",
  DownhillSkiing: "ski",
  CrossCountrySkiing: "ski",
  Snowboarding: "ski",
  HandCycling: "ride",
};

function workoutSport(type: string | undefined, indoor: boolean, openWater: boolean): Sport {
  const key = (type ?? "").replace("HKWorkoutActivityType", "");
  const s = WORKOUT_TYPES[key] ?? "other";
  if (s === "run" && indoor) return "treadmill";
  if (s === "ride" && indoor) return "virtual_ride";
  if (s === "swim" && openWater) return "open_water_swim";
  return s;
}

function toMeters(v: number, unit: string | undefined): number {
  switch (unit) {
    case "km":
      return v * 1000;
    case "mi":
      return v * 1609.344;
    case "yd":
      return v * 0.9144;
    case "ft":
      return v * 0.3048;
    case "cm":
      return v / 100;
    default:
      return v; // m
  }
}

function toKcal(v: number, unit: string | undefined): number {
  return unit === "kJ" ? v / 4.184 : v; // kcal / Cal
}

function toKg(v: number, unit: string | undefined): number {
  if (unit === "lb") return v * 0.45359237;
  if (unit === "g") return v / 1000;
  return v;
}

interface RawWorkout {
  type: string;
  start: number;
  end: number;
  durationS: number | null;
  source: string;
  distanceM: number | null;
  kcal: number | null;
  ascentM: number | null;
  avgHr: number | null;
  maxHr: number | null;
  indoor: boolean;
  openWater: boolean;
  routePath: string | null;
}

interface RoutePoints {
  t: Float64Array;
  lat: Float64Array;
  lng: Float64Array;
  ele: Float32Array;
  n: number;
}

function parseRouteGpx(text: string): RoutePoints | null {
  const t: number[] = [];
  const lat: number[] = [];
  const lng: number[] = [];
  const ele: number[] = [];
  const stack: string[] = [];
  let cur: { lat: number; lng: number; ele: number; t: number } | null = null;
  scanXml(text, {
    open(tag, a) {
      stack.push(tag);
      if (tag === "trkpt") cur = { lat: Number(a.lat), lng: Number(a.lon), ele: NaN, t: NaN };
    },
    close(tag) {
      stack.pop();
      if (tag === "trkpt" && cur) {
        if (Number.isFinite(cur.t)) {
          t.push(cur.t);
          lat.push(cur.lat);
          lng.push(cur.lng);
          ele.push(cur.ele);
        }
        cur = null;
      }
    },
    text(s) {
      if (!cur) return;
      const tag = stack[stack.length - 1];
      if (tag === "ele") cur.ele = Number(s);
      else if (tag === "time") cur.t = Date.parse(s.trim());
    },
  });
  if (t.length < 2) return null;
  return {
    t: Float64Array.from(t),
    lat: Float64Array.from(lat),
    lng: Float64Array.from(lng),
    ele: Float32Array.from(ele),
    n: t.length,
  };
}

export interface ImportOptions {
  /** Only import workouts / daily data on or after this instant. */
  since?: number;
  onProgress?: (fraction: number, phase: string) => void;
}

export async function parseAppleHealthExport(file: File, opts: ImportOptions = {}): Promise<HealthImportResult> {
  const since = opts.since ?? -Infinity;
  const counts: Record<string, number> = {};
  const bump = (k: string) => (counts[k] = (counts[k] ?? 0) + 1);

  const hr = new Series();
  const runPower = new Series();
  const cyclePower = new Series();
  const cycleCadence = new Series();
  const steps = new Series();
  const workouts: RawWorkout[] = [];
  const routes = new Map<string, RoutePoints>();
  const profile: HealthProfile = {};

  // daily aggregates
  const weightByDay = new Map<string, { t: number; v: number }>();
  const fatByDay = new Map<string, { t: number; v: number }>();
  const vo2ByDay = new Map<string, { t: number; v: number }>();
  const rhrByDay = new Map<string, { s: number; n: number }>();
  const hrvByDay = new Map<string, { s: number; n: number }>();
  const kcalInByDaySource = new Map<string, Map<string, number>>();
  const sleepIntervals: { day: string; s: number; e: number }[] = [];
  let heightLatest: { t: number; v: number } | null = null;

  let currentWorkout: RawWorkout | null = null;
  let foundExport = false;

  const handleRecord = (a: Record<string, string>) => {
    const type = a.type;
    if (!type) return;
    const start = parseHealthDate(a.startDate);
    if (!(start >= since) && type !== "HKQuantityTypeIdentifierHeight") return;
    const end = parseHealthDate(a.endDate) || start;
    const v = Number(a.value);
    const day = (a.startDate ?? "").slice(0, 10);
    switch (type) {
      case "HKQuantityTypeIdentifierHeartRate":
        if (v > 0) hr.push(start, end, v);
        bump("heartRate");
        break;
      case "HKQuantityTypeIdentifierRunningPower":
        if (v > 0) runPower.push(start, end, v);
        break;
      case "HKQuantityTypeIdentifierCyclingPower":
        if (v >= 0) cyclePower.push(start, end, v);
        break;
      case "HKQuantityTypeIdentifierCyclingCadence":
        if (v >= 0) cycleCadence.push(start, end, v);
        break;
      case "HKQuantityTypeIdentifierStepCount":
        if (v > 0 && end - start > 0 && end - start <= 10 * 60000) steps.push(start, end, v);
        break;
      case "HKQuantityTypeIdentifierBodyMass": {
        const kg = toKg(v, a.unit);
        const prev = weightByDay.get(day);
        if (kg > 20 && kg < 400 && (!prev || start >= prev.t)) weightByDay.set(day, { t: start, v: kg });
        bump("weight");
        break;
      }
      case "HKQuantityTypeIdentifierBodyFatPercentage": {
        const pct = a.unit === "%" && v <= 1 ? v * 100 : v;
        const prev = fatByDay.get(day);
        if (pct > 2 && pct < 70 && (!prev || start >= prev.t)) fatByDay.set(day, { t: start, v: pct });
        break;
      }
      case "HKQuantityTypeIdentifierVO2Max": {
        const prev = vo2ByDay.get(day);
        if (v > 10 && v < 100 && (!prev || start >= prev.t)) vo2ByDay.set(day, { t: start, v });
        bump("vo2max");
        break;
      }
      case "HKQuantityTypeIdentifierRestingHeartRate": {
        const p = rhrByDay.get(day) ?? { s: 0, n: 0 };
        if (v > 20 && v < 150) {
          p.s += v;
          p.n++;
          rhrByDay.set(day, p);
        }
        bump("restingHr");
        break;
      }
      case "HKQuantityTypeIdentifierHeartRateVariabilitySDNN": {
        const p = hrvByDay.get(day) ?? { s: 0, n: 0 };
        if (v > 0 && v < 400) {
          p.s += v;
          p.n++;
          hrvByDay.set(day, p);
        }
        bump("hrv");
        break;
      }
      case "HKQuantityTypeIdentifierDietaryEnergyConsumed": {
        const src = a.sourceName ?? "?";
        const m = kcalInByDaySource.get(day) ?? new Map<string, number>();
        m.set(src, (m.get(src) ?? 0) + toKcal(v, a.unit));
        kcalInByDaySource.set(day, m);
        break;
      }
      case "HKQuantityTypeIdentifierHeight": {
        const cm = toMeters(v, a.unit) * 100;
        if (cm > 100 && cm < 250 && (!heightLatest || start > heightLatest.t)) heightLatest = { t: start, v: cm };
        break;
      }
      case "HKCategoryTypeIdentifierSleepAnalysis": {
        const val = a.value ?? "";
        if (/Asleep/.test(val) && end > start) {
          sleepIntervals.push({ day: (a.endDate ?? "").slice(0, 10), s: start, e: end });
          bump("sleep");
        }
        break;
      }
    }
  };

  const scanner = new XmlScanner({
    open(tag, a) {
      if (tag === "Record") handleRecord(a);
      else if (tag === "Workout") {
        const start = parseHealthDate(a.startDate);
        const end = parseHealthDate(a.endDate);
        let durationS: number | null = null;
        if (a.duration) {
          const d = Number(a.duration);
          durationS = a.durationUnit === "s" ? d : a.durationUnit === "hr" ? d * 3600 : d * 60;
        }
        currentWorkout = {
          type: a.workoutActivityType ?? "",
          start,
          end,
          durationS,
          source: a.sourceName ?? "Apple Health",
          distanceM: a.totalDistance ? toMeters(Number(a.totalDistance), a.totalDistanceUnit) : null,
          kcal: a.totalEnergyBurned ? toKcal(Number(a.totalEnergyBurned), a.totalEnergyBurnedUnit) : null,
          ascentM: null,
          avgHr: null,
          maxHr: null,
          indoor: false,
          openWater: false,
          routePath: null,
        };
      } else if (currentWorkout) {
        const w = currentWorkout;
        if (tag === "WorkoutStatistics") {
          const t = a.type ?? "";
          if (/Distance/.test(t) && a.sum) w.distanceM = toMeters(Number(a.sum), a.unit);
          else if (t === "HKQuantityTypeIdentifierActiveEnergyBurned" && a.sum) w.kcal = toKcal(Number(a.sum), a.unit);
          else if (t === "HKQuantityTypeIdentifierHeartRate") {
            if (a.average) w.avgHr = Number(a.average);
            if (a.maximum) w.maxHr = Number(a.maximum);
          }
        } else if (tag === "MetadataEntry") {
          if (a.key === "HKIndoorWorkout") w.indoor = a.value === "1";
          else if (a.key === "HKElevationAscended") {
            const [num, unit] = (a.value ?? "").split(" ");
            w.ascentM = toMeters(Number(num), unit);
          } else if (a.key === "HKSwimmingLocationType") w.openWater = a.value === "2";
        } else if (tag === "FileReference") {
          w.routePath = a.path ?? null;
        }
      } else if (tag === "Me") {
        if (a.HKCharacteristicTypeIdentifierDateOfBirth) profile.birthDate = a.HKCharacteristicTypeIdentifierDateOfBirth;
        const sex = a.HKCharacteristicTypeIdentifierBiologicalSex;
        if (sex === "HKBiologicalSexMale") profile.sex = "male";
        else if (sex === "HKBiologicalSexFemale") profile.sex = "female";
      }
    },
    close(tag) {
      if (tag === "Workout" && currentWorkout) {
        if (currentWorkout.start >= since && Number.isFinite(currentWorkout.start)) workouts.push(currentWorkout);
        currentWorkout = null;
      }
    },
  });

  // ---- stream the zip -------------------------------------------------------
  await new Promise<void>((resolve, reject) => {
    const unzip = new Unzip();
    unzip.register(UnzipInflate);
    const decoder = new TextDecoder("utf-8");
    const pendingRoutes: Promise<void>[] = [];
    unzip.onfile = (f: UnzipFile) => {
      const name = f.name;
      if (/(^|\/)export\.xml$/.test(name)) {
        foundExport = true;
        f.ondata = (err, chunk, final) => {
          if (err) return reject(err);
          scanner.push(decoder.decode(chunk, { stream: !final }));
          if (final) scanner.end();
        };
        f.start();
      } else if (/workout-routes\/.+\.gpx$/i.test(name)) {
        const parts: Uint8Array[] = [];
        f.ondata = (err, chunk, final) => {
          if (err) return reject(err);
          parts.push(chunk);
          if (final) {
            const blob = new Blob(parts as BlobPart[]);
            pendingRoutes.push(
              blob.text().then((text) => {
                const r = parseRouteGpx(text);
                if (r && r.t[0] >= since) routes.set(`/${name.replace(/^.*?workout-routes\//, "workout-routes/")}`, r);
              }),
            );
          }
        };
        f.start();
      }
    };
    (async () => {
      try {
        const reader = file.stream().getReader();
        let read = 0;
        for (;;) {
          const { value, done } = await reader.read();
          if (done) {
            unzip.push(new Uint8Array(0), true);
            break;
          }
          read += value.length;
          unzip.push(value, false);
          opts.onProgress?.(read / file.size, "Reading export");
        }
        await Promise.all(pendingRoutes);
        resolve();
      } catch (e) {
        reject(e);
      }
    })();
  });
  if (!foundExport) throw new Error("export.xml not found. Choose the export.zip created by the Health app.");

  // ---- assemble workouts ----------------------------------------------------
  opts.onProgress?.(1, "Assembling workouts");
  const activities: ParsedActivity[] = [];
  for (const w of workouts) {
    const sport = workoutSport(w.type, w.indoor, w.openWater);
    const route = w.routePath ? routes.get(w.routePath) ?? findRouteByTime(routes, w.start, w.end) : findRouteByTime(routes, w.start, w.end);
    const streams = buildWorkoutStreams(w, route, sport, { hr, runPower, cyclePower, cycleCadence, steps });
    const elapsedS = (w.end - w.start) / 1000;
    activities.push({
      sport,
      name: null,
      startTime: new Date(w.start).toISOString(),
      source: "apple_health",
      sourceFileName: "Apple Health export",
      device: w.source,
      externalId: `apple:${w.start}`,
      totals: {
        elapsedS: Number.isFinite(elapsedS) ? elapsedS : null,
        timerS: w.durationS,
        distanceM: w.distanceM,
        calories: w.kcal,
        ascentM: w.ascentM,
        avgHr: w.avgHr,
        maxHr: w.maxHr,
      },
      streams,
    });
  }
  activities.sort((a, b) => a.startTime.localeCompare(b.startTime));

  // ---- daily ----------------------------------------------------------------
  const days = new Map<string, DailyHealth>();
  const getDay = (d: string) => {
    let x = days.get(d);
    if (!x) {
      x = { date: d };
      days.set(d, x);
    }
    return x;
  };
  for (const [d, x] of weightByDay) getDay(d).weightKg = round(x.v, 2);
  for (const [d, x] of fatByDay) getDay(d).bodyFatPct = round(x.v, 1);
  for (const [d, x] of vo2ByDay) getDay(d).vo2maxReported = round(x.v, 1);
  for (const [d, x] of rhrByDay) getDay(d).restingHr = round(x.s / x.n, 1);
  for (const [d, x] of hrvByDay) getDay(d).hrvMs = round(x.s / x.n, 1);
  for (const [d, m] of kcalInByDaySource) getDay(d).caloriesIn = Math.round(Math.max(...m.values()));
  // sleep: union of asleep intervals per wake-up day (removes duplicate sources)
  const byDay = new Map<string, { s: number; e: number }[]>();
  for (const iv of sleepIntervals) {
    const arr = byDay.get(iv.day) ?? [];
    arr.push(iv);
    byDay.set(iv.day, arr);
  }
  for (const [d, arr] of byDay) {
    arr.sort((a, b) => a.s - b.s);
    let total = 0;
    let cs = arr[0].s,
      ce = arr[0].e;
    for (let i = 1; i < arr.length; i++) {
      if (arr[i].s <= ce) ce = Math.max(ce, arr[i].e);
      else {
        total += ce - cs;
        cs = arr[i].s;
        ce = arr[i].e;
      }
    }
    total += ce - cs;
    const hours = total / 3600000;
    if (hours > 0.5 && hours < 20) getDay(d).sleepHours = round(hours, 2);
  }
  if (heightLatest) profile.heightCm = round((heightLatest as { v: number }).v, 1);

  counts.workouts = activities.length;
  counts.routes = routes.size;
  return {
    workouts: activities,
    daily: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
    profile,
    counts,
  };
}

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

function findRouteByTime(routes: Map<string, RoutePoints>, start: number, end: number): RoutePoints | undefined {
  for (const r of routes.values()) {
    if (r.t[0] >= start - 120000 && r.t[0] <= end && r.t[r.n - 1] <= end + 120000) return r;
  }
  return undefined;
}

/** Linear interpolation of a sparse series at time `ms` (null if no sample within maxGap). */
function sampleAt(series: Series, idx: number[], ms: number, cursor: { k: number }, maxGap: number): number | null {
  while (cursor.k + 1 < idx.length && series.start[idx[cursor.k + 1]] <= ms) cursor.k++;
  const i0 = idx[cursor.k];
  const i1 = idx[cursor.k + 1];
  if (i0 === undefined) return null;
  const t0 = series.start[i0];
  if (t0 > ms) return t0 - ms <= maxGap ? series.val[i0] : null;
  if (i1 === undefined) return ms - t0 <= maxGap ? series.val[i0] : null;
  const t1 = series.start[i1];
  if (t1 - t0 > maxGap * 2) return ms - t0 <= maxGap ? series.val[i0] : t1 - ms <= maxGap ? series.val[i1] : null;
  return series.val[i0] + ((series.val[i1] - series.val[i0]) * (ms - t0)) / (t1 - t0 || 1);
}

function buildWorkoutStreams(
  w: RawWorkout,
  route: RoutePoints | undefined,
  sport: Sport,
  s: { hr: Series; runPower: Series; cyclePower: Series; cycleCadence: Series; steps: Series },
): Streams {
  const hrIdx = s.hr.range(w.start - 10000, w.end + 10000);
  const isRun = sport === "run" || sport === "trail_run" || sport === "treadmill";
  const isRide = sport === "ride" || sport === "virtual_ride" || sport === "mtb" || sport === "gravel_ride" || sport === "ebike";
  const pwrSeries = isRun ? s.runPower : isRide ? s.cyclePower : null;
  const pwrIdx = pwrSeries ? pwrSeries.range(w.start - 10000, w.end + 10000) : [];
  const cadIdx = isRide ? s.cycleCadence.range(w.start - 10000, w.end + 10000) : [];
  const stepIdx = isRun ? s.steps.range(w.start - 600000, w.end) : [];

  // time base: GPS points if available, otherwise HR sample times
  let times: number[];
  if (route) {
    times = [];
    for (let i = 0; i < route.n; i++) if (route.t[i] >= w.start - 5000 && route.t[i] <= w.end + 5000) times.push(route.t[i]);
  } else {
    times = hrIdx.map((i) => s.hr.start[i]).filter((t) => t >= w.start && t <= w.end);
    if (times.length && times[0] > w.start) times.unshift(w.start);
  }
  if (times.length < 2) return { t: [] };
  const t0 = times[0];
  const out: Streams = { t: times.map((t) => Math.round((t - t0) / 100) / 10) };

  if (route) {
    const lat: (number | null)[] = [];
    const lng: (number | null)[] = [];
    const alt: (number | null)[] = [];
    let k = 0;
    for (const t of times) {
      while (k < route.n && route.t[k] < t) k++;
      lat.push(route.lat[k]);
      lng.push(route.lng[k]);
      alt.push(Number.isFinite(route.ele[k]) ? route.ele[k] : null);
    }
    out.lat = lat;
    out.lng = lng;
    if (alt.some((v) => v !== null)) out.alt = alt;
  }
  if (hrIdx.length) {
    const c = { k: 0 };
    const v = times.map((t) => {
      const x = sampleAt(s.hr, hrIdx, t, c, 30000);
      return x === null ? null : Math.round(x);
    });
    if (v.some((x) => x !== null)) out.hr = v;
  }
  if (pwrSeries && pwrIdx.length) {
    const c = { k: 0 };
    const v = times.map((t) => sampleAt(pwrSeries, pwrIdx, t, c, 15000));
    if (v.some((x) => x !== null)) out.pwr = v.map((x) => (x === null ? null : Math.round(x)));
  }
  if (cadIdx.length) {
    const c = { k: 0 };
    const v = times.map((t) => sampleAt(s.cycleCadence, cadIdx, t, c, 15000));
    if (v.some((x) => x !== null)) out.cad = v.map((x) => (x === null ? null : Math.round(x)));
  }
  if (stepIdx.length) {
    // steps/min from step-count intervals; stored as strides/min like FIT running cadence
    const cad = times.map((t) => {
      for (let j = stepIdx.length - 1; j >= 0; j--) {
        const i = stepIdx[j];
        if (s.steps.start[i] <= t && s.steps.end[i] >= t) {
          const spm = s.steps.val[i] / ((s.steps.end[i] - s.steps.start[i]) / 60000);
          return spm > 60 && spm < 260 ? Math.round(spm / 2) : null;
        }
        if (s.steps.end[i] < t - 600000) break;
      }
      return null;
    });
    if (cad.filter((x) => x !== null).length > times.length * 0.3) out.cad = cad;
  }
  return out;
}
