import type { ParsedActivity, Streams } from "@/lib/analysis/types";
import type { Sport } from "@/lib/analysis/sports";
import { sportFromText } from "./common";
import { parseHealthDate } from "./healthDate";
import type { DailyHealth, HealthProfile } from "./healthTypes";

/**
 * Parser for the JSON that the "Health Auto Export" iOS app POSTs from its REST API
 * automations (https://help.healthyapps.dev/en/health-auto-export/export-format).
 * Supports workout export Version 2 (recommended) and Version 1 (legacy), and the
 * health-metric format with and without "Summarize Data".
 */

type Qty = { qty?: unknown; units?: unknown };
type Json = Record<string, unknown>;

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

function toMeters(v: number, unit: string | null): number {
  switch ((unit ?? "m").toLowerCase()) {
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
    case "in":
      return v * 0.0254;
    default:
      return v;
  }
}

function toKcal(v: number, unit: string | null): number {
  return (unit ?? "").toLowerCase() === "kj" ? v / 4.184 : v;
}

function toKg(v: number, unit: string | null): number {
  const u = (unit ?? "kg").toLowerCase();
  if (u === "lb" || u === "lbs") return v * 0.45359237;
  if (u === "g") return v / 1000;
  if (u === "st") return v * 6.35029318;
  return v;
}

function qtyOf(v: unknown): { v: number; units: string | null } | null {
  if (!isObj(v)) return null;
  const q = num((v as Qty).qty);
  return q === null ? null : { v: q, units: str((v as Qty).units) };
}

/** Normalised metric key: "weight_body_mass" → "weightbodymass" */
const key = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

const METRIC = {
  weight: ["weightbodymass", "bodymass", "weight"],
  bodyFat: ["bodyfatpercentage", "bodyfat"],
  restingHr: ["restingheartrate"],
  hrv: ["heartratevariability", "heartratevariabilitysdnn", "hrv"],
  vo2: ["vo2max"],
  dietary: ["dietaryenergy"],
  height: ["height"],
  sleep: ["sleepanalysis"],
};

export interface HaeResult {
  workouts: ParsedActivity[];
  daily: DailyHealth[];
  profile: HealthProfile;
  /** names of metrics that were present but not used */
  ignoredMetrics: string[];
  warnings: string[];
}

/** A day key in the device's local time: the first 10 chars of "yyyy-MM-dd HH:mm:ss Z". */
const dayOf = (d: string | null) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : null);

export function parseHealthAutoExport(body: unknown): HaeResult {
  const warnings: string[] = [];
  const root = isObj(body) && isObj(body.data) ? (body.data as Json) : isObj(body) ? (body as Json) : {};
  const metrics = Array.isArray(root.metrics) ? (root.metrics as unknown[]) : [];
  const workoutsIn = Array.isArray(root.workouts) ? (root.workouts as unknown[]) : [];

  // ---------------- metrics ----------------
  const days = new Map<string, DailyHealth>();
  const day = (d: string) => {
    let x = days.get(d);
    if (!x) {
      x = { date: d };
      days.set(d, x);
    }
    return x;
  };
  const avg = new Map<string, { s: number; n: number }>(); // `${field}|${day}`
  const latest = new Map<string, { t: number; v: number }>();
  const kcalBySource = new Map<string, Map<string, number>>();
  const sleepSegments: { day: string; s: number; e: number }[] = [];
  const profile: HealthProfile = {};
  const ignored = new Set<string>();

  for (const m of metrics) {
    if (!isObj(m)) continue;
    const name = str(m.name) ?? "";
    const k = key(name);
    const unit = str(m.units);
    const data = Array.isArray(m.data) ? (m.data as unknown[]) : [];
    const kind = (Object.keys(METRIC) as (keyof typeof METRIC)[]).find((x) => METRIC[x].includes(k));
    if (!kind) {
      if (name) ignored.add(name);
      continue;
    }
    for (const p of data) {
      if (!isObj(p)) continue;
      const date = str(p.date) ?? str(p.start) ?? str(p.startDate);
      const d = dayOf(date);
      if (!d) continue;
      const t = parseHealthDate(date ?? undefined);
      if (kind === "sleep") {
        const total = num(p.totalSleep);
        if (total !== null) {
          // summarized: one entry per day, hours
          if (total > 0.5 && total < 20) day(d).sleepHours = Math.round(total * 100) / 100;
          continue;
        }
        const value = (str(p.value) ?? "").toLowerCase();
        if (["core", "rem", "deep", "asleep", "unspecified"].includes(value)) {
          const s = parseHealthDate((str(p.startDate) ?? str(p.start) ?? date) ?? undefined);
          const endStr = str(p.endDate) ?? str(p.end);
          const e = parseHealthDate(endStr ?? undefined);
          if (Number.isFinite(s) && Number.isFinite(e) && e > s) sleepSegments.push({ day: dayOf(endStr) ?? d, s, e });
        }
        continue;
      }
      const q = num(p.qty);
      if (q === null) continue;
      switch (kind) {
        case "weight": {
          const kg = toKg(q, unit);
          const k2 = `w|${d}`;
          const cur = latest.get(k2);
          if (kg > 20 && kg < 400 && (!cur || t >= cur.t)) latest.set(k2, { t, v: kg });
          break;
        }
        case "bodyFat": {
          const pct = q <= 1 ? q * 100 : q;
          if (pct > 2 && pct < 70) day(d).bodyFatPct = Math.round(pct * 10) / 10;
          break;
        }
        case "vo2":
          if (q > 10 && q < 100) day(d).vo2maxReported = Math.round(q * 10) / 10;
          break;
        case "restingHr":
        case "hrv": {
          const ok = kind === "restingHr" ? q > 20 && q < 150 : q > 0 && q < 400;
          if (!ok) break;
          const k2 = `${kind}|${d}`;
          const a = avg.get(k2) ?? { s: 0, n: 0 };
          a.s += q;
          a.n++;
          avg.set(k2, a);
          break;
        }
        case "dietary": {
          const src = str(p.source) ?? "?";
          const mm = kcalBySource.get(d) ?? new Map<string, number>();
          mm.set(src, (mm.get(src) ?? 0) + toKcal(q, unit));
          kcalBySource.set(d, mm);
          break;
        }
        case "height": {
          const cm = toMeters(q, unit) * 100;
          if (cm > 100 && cm < 250) profile.heightCm = Math.round(cm * 10) / 10;
          break;
        }
      }
    }
  }
  for (const [k2, v] of latest) day(k2.slice(2)).weightKg = Math.round(v.v * 100) / 100;
  for (const [k2, a] of avg) {
    const [kind, d] = k2.split("|");
    if (kind === "restingHr") day(d).restingHr = Math.round((a.s / a.n) * 10) / 10;
    else day(d).hrvMs = Math.round((a.s / a.n) * 10) / 10;
  }
  for (const [d, mm] of kcalBySource) day(d).caloriesIn = Math.round(Math.max(...mm.values()));
  // unsummarized sleep: union of asleep segments per wake-up day (removes overlapping sources)
  const segByDay = new Map<string, { s: number; e: number }[]>();
  for (const s of sleepSegments) segByDay.set(s.day, [...(segByDay.get(s.day) ?? []), s]);
  for (const [d, arr] of segByDay) {
    arr.sort((a, b) => a.s - b.s);
    let total = 0;
    let cs = arr[0].s;
    let ce = arr[0].e;
    for (const iv of arr.slice(1)) {
      if (iv.s <= ce) ce = Math.max(ce, iv.e);
      else {
        total += ce - cs;
        cs = iv.s;
        ce = iv.e;
      }
    }
    total += ce - cs;
    const h = total / 3600000;
    if (h > 0.5 && h < 20) day(d).sleepHours = Math.round(h * 100) / 100;
  }

  // ---------------- workouts ----------------
  const workouts: ParsedActivity[] = [];
  for (const w of workoutsIn) {
    if (!isObj(w)) continue;
    try {
      const a = parseWorkout(w);
      if (a) workouts.push(a);
    } catch (e) {
      warnings.push(`Skipped workout "${str(w.name) ?? "?"}" at ${str(w.start) ?? "?"}: ${e instanceof Error ? e.message : "invalid"}`);
    }
  }

  return {
    workouts,
    daily: [...days.values()].filter((d) => Object.keys(d).length > 1).sort((a, b) => a.date.localeCompare(b.date)),
    profile,
    ignoredMetrics: [...ignored],
    warnings,
  };
}

function workoutSport(name: string, isIndoor: boolean, location: string | null): Sport {
  let s = sportFromText(name) ?? "workout";
  if (s === "run" && isIndoor) s = "treadmill";
  if (s === "ride" && isIndoor) s = "virtual_ride";
  if ((s === "walk" || s === "hike") && isIndoor) s = "walk";
  if ((s === "swim" || s === "open_water_swim") && location) s = location === "Open Water" ? "open_water_swim" : "swim";
  return s;
}

type Sample = { t: number; v: number };

function series(arr: unknown, pick: (p: Json) => number | null): Sample[] {
  if (!Array.isArray(arr)) return [];
  const out: Sample[] = [];
  for (const p of arr) {
    if (!isObj(p)) continue;
    const t = parseHealthDate((str(p.date) ?? str(p.timestamp)) ?? undefined);
    const v = pick(p);
    if (Number.isFinite(t) && v !== null && Number.isFinite(v)) out.push({ t, v });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Value at time t: linear interpolation between neighbours within maxGap ms, else nearest within maxGap. */
function sampler(s: Sample[], maxGap: number) {
  let k = 0;
  return (t: number): number | null => {
    if (!s.length) return null;
    while (k + 1 < s.length && s[k + 1].t <= t) k++;
    const a = s[k];
    const b = s[k + 1];
    if (a.t > t) return a.t - t <= maxGap ? a.v : null;
    if (!b) return t - a.t <= maxGap ? a.v : null;
    if (b.t - a.t <= maxGap * 2) return a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t || 1);
    if (t - a.t <= maxGap) return a.v;
    if (b.t - t <= maxGap) return b.v;
    return null;
  };
}

function medianSpacing(s: Sample[]): number {
  if (s.length < 2) return 60000;
  const d = s.slice(1).map((x, i) => x.t - s[i].t).sort((a, b) => a - b);
  return d[d.length >> 1] || 60000;
}

function parseWorkout(w: Json): ParsedActivity | null {
  const name = str(w.name) ?? "Workout";
  const startStr = str(w.start);
  const endStr = str(w.end);
  const start = parseHealthDate(startStr ?? undefined);
  const end = parseHealthDate(endStr ?? undefined);
  if (!Number.isFinite(start)) throw new Error("missing start time");
  const isIndoor = w.isIndoor === true || str(w.location) === "Indoor";
  const sport = workoutSport(name, isIndoor, str(w.location));

  // ---- totals
  const distance = qtyOf(w.distance);
  const activeEnergy = qtyOf(w.activeEnergyBurned) ?? qtyOf(w.activeEnergy); // v2 object / v1 object
  const ascent = qtyOf(w.elevationUp) ?? (isObj(w.elevation) ? qtyOf((w.elevation as Json).ascent) : null);
  const descent = qtyOf(w.elevationDown) ?? (isObj(w.elevation) ? qtyOf((w.elevation as Json).descent) : null);
  const hrSummary = isObj(w.heartRate) ? (w.heartRate as Json) : null;
  const avgHr = qtyOf(hrSummary?.avg) ?? qtyOf(w.avgHeartRate);
  const maxHr = qtyOf(hrSummary?.max) ?? qtyOf(w.maxHeartRate);
  const durationRaw = num(w.duration);
  const elapsedS = Number.isFinite(end) && end > start ? (end - start) / 1000 : null;
  // v2 duration is seconds; v1 exports have sometimes used minutes – detect by comparing with start/end
  let timerS: number | null = durationRaw;
  if (timerS !== null && elapsedS !== null && timerS * 60 <= elapsedS * 1.05 && timerS < elapsedS / 20) timerS = timerS * 60;

  // ---- streams
  const routeRaw = Array.isArray(w.route) ? (w.route as unknown[]) : [];
  const route = routeRaw
    .filter(isObj)
    .map((p) => ({
      t: parseHealthDate(str(p.timestamp) ?? undefined),
      lat: num(p.latitude) ?? num(p.lat),
      lng: num(p.longitude) ?? num(p.lon),
      alt: num(p.altitude),
      spd: num(p.speed),
      hAcc: num(p.horizontalAccuracy),
    }))
    .filter((p) => Number.isFinite(p.t) && p.lat !== null && p.lng !== null && (p.hAcc === null || p.hAcc <= 50))
    .sort((a, b) => a.t - b.t);
  const hr = series(w.heartRateData, (p) => num(p.Avg) ?? num(p.qty));
  const isRide = ["ride", "virtual_ride", "mtb", "gravel_ride", "ebike"].includes(sport);
  const isRun = ["run", "trail_run", "treadmill"].includes(sport);
  const power = series(isRide ? w.cyclingPower : w.runningPower, (p) => num(p.qty));
  const cyclingCad = isRide ? series(w.cyclingCadence, (p) => num(p.qty)) : [];
  const steps = isRun ? series(w.stepCount, (p) => num(p.qty)) : [];
  const distSeries = series(isRide ? w.cyclingDistance : w.walkingAndRunningDistance ?? w.walkingRunningDistance, (p) => {
    const q = num(p.qty);
    return q === null ? null : toMeters(q, str(p.units));
  });

  let times: number[];
  if (route.length >= 2) times = route.map((p) => p.t);
  else if (hr.length >= 2) times = hr.map((p) => p.t);
  else times = [];
  const streams: Streams = { t: [] };
  if (times.length >= 2) {
    const t0 = times[0];
    streams.t = times.map((t) => Math.round((t - t0) / 100) / 10);
    if (route.length >= 2) {
      streams.lat = route.map((p) => p.lat);
      streams.lng = route.map((p) => p.lng);
      if (route.some((p) => p.alt !== null)) streams.alt = route.map((p) => p.alt);
      if (route.some((p) => p.spd !== null && p.spd >= 0)) streams.spd = route.map((p) => (p.spd !== null && p.spd >= 0 ? p.spd : null));
    }
    if (hr.length) {
      const at = sampler(hr, Math.max(30000, medianSpacing(hr)));
      const v = times.map((t) => {
        const x = at(t);
        return x === null ? null : Math.round(x);
      });
      if (v.some((x) => x !== null)) streams.hr = v;
    }
    if (power.length) {
      const at = sampler(power, Math.max(15000, medianSpacing(power)));
      const v = times.map((t) => at(t));
      if (v.some((x) => x !== null)) streams.pwr = v.map((x) => (x === null ? null : Math.round(x)));
    }
    if (cyclingCad.length) {
      const at = sampler(cyclingCad, Math.max(15000, medianSpacing(cyclingCad)));
      const v = times.map((t) => at(t));
      if (v.some((x) => x !== null)) streams.cad = v.map((x) => (x === null ? null : Math.round(x)));
    }
    if (steps.length >= 3) {
      // step counts per time group → steps/min, stored per leg (strides/min) like FIT running cadence
      const spacing = medianSpacing(steps);
      const perMin = steps.map((s) => ({ t: s.t, v: (s.v / spacing) * 60000 }));
      const at = sampler(perMin, spacing * 1.5);
      const v = times.map((t) => {
        const x = at(t);
        return x !== null && x > 60 && x < 260 ? Math.round(x / 2) : null;
      });
      if (v.filter((x) => x !== null).length > times.length * 0.3) streams.cad = v;
    }
    if (route.length < 2 && distSeries.length >= 2) {
      // indoor / no GPS: cumulative distance from the per-interval distance series
      let cum = 0;
      const cumSeries = distSeries.map((s) => ({ t: s.t, v: (cum += s.v) }));
      const at = sampler(cumSeries, Number.POSITIVE_INFINITY);
      streams.dist = times.map((t) => {
        if (t < cumSeries[0].t) return 0;
        return at(t);
      });
    }
  }

  const id = str(w.id);
  return {
    sport,
    name: null,
    startTime: new Date(start).toISOString(),
    source: "apple_health",
    sourceFileName: "Health Auto Export",
    device: isObj(w.source) ? (str((w.source as Json).name) ?? "Apple Health") : "Apple Health",
    externalId: id ? `hae:${id}` : `apple:${start}`,
    totals: {
      elapsedS,
      timerS: timerS ?? elapsedS,
      distanceM: distance ? toMeters(distance.v, distance.units) : null,
      calories: activeEnergy ? toKcal(activeEnergy.v, activeEnergy.units) : null,
      ascentM: ascent ? toMeters(ascent.v, ascent.units) : null,
      descentM: descent ? toMeters(descent.v, descent.units) : null,
      avgHr: avgHr?.v ?? null,
      maxHr: maxHr?.v ?? null,
    },
    streams,
  };
}
