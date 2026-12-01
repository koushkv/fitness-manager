import "server-only";
import { and, eq, gte, lte } from "drizzle-orm";
import { db } from "@/lib/db";
import { activities, activityStreams, bestEfforts, gear, type NewActivity } from "@/lib/db/schema";
import { summarize } from "@/lib/analysis/summarize";
import { type Sport, sportFamily, sportLabel } from "@/lib/analysis/sports";
import type { ActivitySummary, ParsedActivity, Streams } from "@/lib/analysis/types";
import { safeTz } from "@/lib/format";
import { matchSegmentsForActivity } from "./segments";

export function defaultActivityName(sport: Sport, start: Date, tz: string): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: safeTz(tz) }).format(start),
  );
  const part =
    hour >= 4 && hour < 11
      ? "Morning"
      : hour < 14 && hour >= 11
        ? "Lunch"
        : hour >= 14 && hour < 17
          ? "Afternoon"
          : hour >= 17 && hour < 21
            ? "Evening"
            : "Night";
  return `${part} ${sportLabel(sport)}`;
}

export interface IngestResult {
  id: string;
  name: string;
  duplicateOf?: string;
}

/** Look for an activity that is the same recording (same external id, or same start ±90 s and family). */
async function findDuplicate(userId: string, parsed: ParsedActivity, start: Date): Promise<string | null> {
  if (parsed.externalId) {
    const byExt = await db
      .select({ id: activities.id })
      .from(activities)
      .where(and(eq(activities.userId, userId), eq(activities.externalId, parsed.externalId)))
      .limit(1);
    if (byExt[0]) return byExt[0].id;
  }
  const near = await db
    .select({ id: activities.id, sport: activities.sport })
    .from(activities)
    .where(
      and(
        eq(activities.userId, userId),
        gte(activities.startTime, new Date(start.getTime() - 90000)),
        lte(activities.startTime, new Date(start.getTime() + 90000)),
      ),
    );
  const fam = sportFamily(parsed.sport);
  const dup = near.find((r) => sportFamily(r.sport as Sport) === fam);
  return dup?.id ?? null;
}

export function summaryColumns(summary: ActivitySummary) {
  return {
    elapsedS: summary.elapsedS,
    movingS: summary.movingS,
    distanceM: summary.distanceM,
    elevationGainM: summary.elevationGainM,
    elevationLossM: summary.elevationLossM,
    avgSpeed: summary.avgSpeed,
    maxSpeed: summary.maxSpeed,
    gapSpeed: summary.gapSpeed,
    ngpSpeed: summary.ngpSpeed,
    avgHr: summary.avgHr,
    maxHr: summary.maxHr,
    avgCadence: summary.avgCadence,
    maxCadence: summary.maxCadence,
    avgPower: summary.avgPower,
    maxPower: summary.maxPower,
    normalizedPower: summary.normalizedPower,
    avgTemp: summary.avgTemp,
    decouplingPct: summary.decouplingPct,
    efficiencyFactor: summary.efficiencyFactor,
    hasGps: summary.hasGps,
    startLat: summary.startLat,
    startLng: summary.startLng,
    endLat: summary.endLat,
    endLng: summary.endLng,
    polyline: summary.polyline,
    fingerprint: summary.fingerprint,
    hrHistogram: summary.hrHistogram,
    powerHistogram: summary.powerHistogram,
    powerCurve: summary.powerCurve,
    steadyWindows: summary.steadyWindows,
    splitsMetric: summary.splitsMetric,
    splitsImperial: summary.splitsImperial,
    laps: summary.laps,
  } satisfies Partial<NewActivity>;
}

export async function ingestActivity(
  userId: string,
  tz: string,
  parsed: ParsedActivity,
  overrides: {
    name?: string;
    sport?: Sport;
    description?: string;
    rpe?: number | null;
    workoutType?: string | null;
  } = {},
): Promise<IngestResult> {
  const sport = (overrides.sport ?? parsed.sport) as Sport;
  const input: ParsedActivity = { ...parsed, sport };
  const start = new Date(parsed.startTime);
  if (Number.isNaN(start.getTime())) throw new Error("Invalid start time");
  if (start.getTime() > Date.now() + 86400000) throw new Error("Start time is in the future");

  const dup = await findDuplicate(userId, input, start);
  if (dup) {
    const row = (await db.select({ name: activities.name }).from(activities).where(eq(activities.id, dup)).limit(1))[0];
    return { id: dup, name: row?.name ?? "", duplicateOf: dup };
  }

  const { summary, streams } = summarize(input);
  if (summary.elapsedS <= 0 && summary.movingS <= 0) throw new Error("Activity has no duration");

  const defaultGear = (
    await db
      .select({ id: gear.id })
      .from(gear)
      .where(and(eq(gear.userId, userId), eq(gear.isDefaultFor, sportFamily(sport)), eq(gear.retired, false)))
      .limit(1)
  )[0];

  const name = overrides.name?.trim() || parsed.name?.trim() || defaultActivityName(sport, start, tz);
  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(activities)
      .values({
        userId,
        name,
        description: overrides.description ?? null,
        sport,
        workoutType: overrides.workoutType ?? null,
        startTime: start,
        ...summaryColumns(summary),
        deviceCalories: parsed.totals?.calories && parsed.totals.calories > 0 ? parsed.totals.calories : null,
        rpe: overrides.rpe ?? null,
        source: parsed.source,
        sourceFileName: parsed.sourceFileName ?? null,
        device: parsed.device ?? null,
        externalId: parsed.externalId ?? null,
        gearId: defaultGear?.id ?? null,
        trainer: sport === "virtual_ride" || sport === "treadmill",
      })
      .returning({ id: activities.id });
    if (streams.t.length > 1) {
      await tx.insert(activityStreams).values({ activityId: row.id, data: compactStreams(streams) });
    }
    if (summary.bestEfforts.length) {
      await tx.insert(bestEfforts).values(
        summary.bestEfforts.map((b) => ({
          userId,
          activityId: row.id,
          effortKey: b.key,
          distanceM: b.distanceM,
          elapsedS: b.elapsedS,
          startOffsetS: b.startOffsetS,
          achievedAt: start,
        })),
      );
    }
    return row.id;
  });

  if (summary.hasGps) {
    try {
      await matchSegmentsForActivity(userId, id);
    } catch (e) {
      console.error("segment matching failed", e);
    }
  }
  return { id, name };
}

/** Round stream values to sensible precision to keep storage small. */
export function compactStreams(s: Streams): Streams {
  const r = (arr: (number | null)[] | undefined, d: number) =>
    arr?.map((v) => (v === null ? null : Math.round(v * 10 ** d) / 10 ** d));
  const out: Streams = { t: s.t.map((v) => Math.round(v * 10) / 10) };
  if (s.lat) out.lat = r(s.lat, 6);
  if (s.lng) out.lng = r(s.lng, 6);
  if (s.alt) out.alt = r(s.alt, 1);
  if (s.hr) out.hr = r(s.hr, 0);
  if (s.cad) out.cad = r(s.cad, 1);
  if (s.pwr) out.pwr = r(s.pwr, 0);
  if (s.dist) out.dist = r(s.dist, 1);
  if (s.spd) out.spd = r(s.spd, 2);
  if (s.temp) out.temp = r(s.temp, 1);
  return out;
}
