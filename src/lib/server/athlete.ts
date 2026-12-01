import "server-only";
import { cache } from "react";
import { and, desc, eq, gte, isNotNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { activities, bestEfforts, bodyMetrics, type Profile } from "@/lib/db/schema";
import { getProfile } from "@/lib/auth/dal";
import { ageFromBirthDate, safeTz, type Units } from "@/lib/format";
import { estimateLthr, hrZones, powerZones, tanakaMaxHr, type HrZoneMethod, type Sex, type Zone } from "@/lib/analysis/hr";
import { trainingPaces, vdot } from "@/lib/analysis/vo2";
import { ftpFromCurve } from "@/lib/analysis/power";
import type { Physiology } from "@/lib/analysis/load";
import type { BodyInfo } from "@/lib/analysis/calories";
import type { PowerCurve } from "@/lib/analysis/types";

export type ValueSource = "profile" | "measured" | "observed" | "age" | "estimated";
export interface Sourced {
  value: number;
  source: ValueSource;
  note?: string;
}

export interface AthleteContext {
  userId: string;
  profile: Profile;
  units: Units;
  tz: string;
  weekStartsOn: number;
  sex: Sex | null;
  age: number | null;
  heightCm: number | null;
  weight: Sourced | null;
  maxHr: Sourced | null;
  restingHr: Sourced | null;
  lthr: Sourced | null;
  ftp: Sourced | null;
  /** running threshold speed (m/s) */
  thresholdSpeed: Sourced | null;
  /** best VDOT from race-like efforts in the last 120 days */
  currentVdot: { value: number; effortKey: string; activityId: string; achievedAt: Date } | null;
  hrZones: Zone[] | null;
  powerZones: Zone[] | null;
  physiology: Physiology;
  body: BodyInfo;
  missing: string[];
}

const DAY = 86400000;

export const getAthleteContext = cache(async (userId: string): Promise<AthleteContext> => {
  const profile = await getProfile(userId);
  const units: Units = profile.units === "imperial" ? "imperial" : "metric";
  const tz = safeTz(profile.timezone);
  const sex: Sex | null = profile.sex === "male" || profile.sex === "female" ? profile.sex : null;
  const age = ageFromBirthDate(profile.birthDate);

  const since60 = new Date(Date.now() - 60 * DAY).toISOString().slice(0, 10);
  const since120 = new Date(Date.now() - 120 * DAY);
  const since730 = new Date(Date.now() - 730 * DAY);

  const [latestWeight, restingRows, maxObserved, vdotRows, powerCurves] = await Promise.all([
    db
      .select({ weightKg: bodyMetrics.weightKg, date: bodyMetrics.date })
      .from(bodyMetrics)
      .where(and(eq(bodyMetrics.userId, userId), isNotNull(bodyMetrics.weightKg)))
      .orderBy(desc(bodyMetrics.date))
      .limit(1),
    db
      .select({ restingHr: bodyMetrics.restingHr })
      .from(bodyMetrics)
      .where(and(eq(bodyMetrics.userId, userId), isNotNull(bodyMetrics.restingHr), gte(bodyMetrics.date, since60))),
    db
      .select({ v: sql<number | null>`max(${activities.maxHr})` })
      .from(activities)
      .where(and(eq(activities.userId, userId), gte(activities.startTime, since730))),
    db
      .select({
        effortKey: bestEfforts.effortKey,
        distanceM: bestEfforts.distanceM,
        elapsedS: bestEfforts.elapsedS,
        activityId: bestEfforts.activityId,
        achievedAt: bestEfforts.achievedAt,
      })
      .from(bestEfforts)
      .where(
        and(
          eq(bestEfforts.userId, userId),
          gte(bestEfforts.achievedAt, since120),
          gte(bestEfforts.distanceM, 1500),
          sql`${bestEfforts.effortKey} not like 'ride_%'`,
        ),
      ),
    db
      .select({ curve: activities.powerCurve })
      .from(activities)
      .where(and(eq(activities.userId, userId), gte(activities.startTime, new Date(Date.now() - 90 * DAY)), isNotNull(activities.powerCurve))),
  ]);

  const missing: string[] = [];

  // weight
  let weight: Sourced | null = null;
  if (latestWeight[0]?.weightKg) weight = { value: latestWeight[0].weightKg, source: "measured", note: `logged ${latestWeight[0].date}` };
  else if (profile.weightKg) weight = { value: profile.weightKg, source: "profile" };
  else missing.push("weight");

  // max HR
  let maxHr: Sourced | null = null;
  const observed = maxObserved[0]?.v ? Math.round(Number(maxObserved[0].v)) : null;
  if (profile.maxHr) maxHr = { value: profile.maxHr, source: "profile" };
  else {
    const fromAge = age !== null ? tanakaMaxHr(age) : null;
    if (observed && (!fromAge || observed >= fromAge))
      maxHr = { value: observed, source: "observed", note: "highest heart rate recorded in the last 2 years" };
    else if (fromAge) maxHr = { value: fromAge, source: "age", note: "Tanaka formula 208 − 0.7 × age" };
    missing.push("maxHr");
  }

  // resting HR
  let restingHr: Sourced | null = null;
  if (profile.restingHr) restingHr = { value: profile.restingHr, source: "profile" };
  else if (restingRows.length >= 3) {
    const vals = restingRows.map((r) => r.restingHr!).sort((a, b) => a - b);
    restingHr = { value: Math.round(vals[Math.floor(vals.length / 2)]), source: "measured", note: "median of the last 60 days" };
  } else missing.push("restingHr");

  // LTHR
  let lthr: Sourced | null = null;
  if (profile.lthr) lthr = { value: profile.lthr, source: "profile" };
  else if (maxHr && restingHr)
    lthr = { value: estimateLthr(maxHr.value, restingHr.value), source: "estimated", note: "85% of heart-rate reserve" };

  // VDOT
  let currentVdot: AthleteContext["currentVdot"] = null;
  for (const r of vdotRows) {
    const v = vdot(r.distanceM, r.elapsedS);
    if (v && (!currentVdot || v > currentVdot.value))
      currentVdot = { value: v, effortKey: r.effortKey, activityId: r.activityId, achievedAt: r.achievedAt };
  }

  // FTP
  let ftp: Sourced | null = null;
  if (profile.ftp) ftp = { value: profile.ftp, source: "profile" };
  else {
    let best20: number | null = null;
    for (const r of powerCurves) {
      const est = ftpFromCurve((r.curve ?? []) as PowerCurve);
      if (est && (!best20 || est > best20)) best20 = est;
    }
    if (best20) ftp = { value: best20, source: "estimated", note: "95% of best 20-min power (last 90 days)" };
  }

  // threshold speed
  let thresholdSpeed: Sourced | null = null;
  if (profile.thresholdPaceSPerKm) thresholdSpeed = { value: 1000 / profile.thresholdPaceSPerKm, source: "profile" };
  else if (currentVdot)
    thresholdSpeed = { value: trainingPaces(currentVdot.value).threshold, source: "estimated", note: "Daniels T-pace from your VDOT" };

  if (!sex) missing.push("sex");
  if (age === null) missing.push("birthDate");

  const method = (["max", "hrr", "lthr", "custom"].includes(profile.hrZoneMethod) ? profile.hrZoneMethod : "max") as HrZoneMethod;
  const zones = hrZones({
    method,
    maxHr: maxHr?.value ?? null,
    restingHr: restingHr?.value ?? null,
    lthr: lthr?.value ?? null,
    custom: profile.customHrZones ?? null,
  });

  return {
    userId,
    profile,
    units,
    tz,
    weekStartsOn: profile.weekStartsOn ?? 1,
    sex,
    age,
    heightCm: profile.heightCm ?? null,
    weight,
    maxHr,
    restingHr,
    lthr,
    ftp,
    thresholdSpeed,
    currentVdot,
    hrZones: zones,
    powerZones: powerZones(ftp?.value ?? null),
    physiology: {
      maxHr: maxHr?.value ?? null,
      restingHr: restingHr?.value ?? null,
      lthr: lthr?.value ?? null,
      ftp: ftp?.value ?? null,
      thresholdSpeed: thresholdSpeed?.value ?? null,
      sex,
    },
    body: { weightKg: weight?.value ?? null, age, sex },
    missing,
  };
});
