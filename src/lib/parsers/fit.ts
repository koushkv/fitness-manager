import { Decoder, Stream } from "@garmin/fitsdk";
import type { ParsedActivity, ParsedLap } from "@/lib/analysis/types";
import type { Sport } from "@/lib/analysis/sports";
import { StreamBuilder } from "./common";

const SEMI_TO_DEG = 180 / 2 ** 31;

type Mesg = Record<string, unknown>;
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const dateMs = (v: unknown): number | undefined =>
  v instanceof Date ? v.getTime() : typeof v === "string" ? Date.parse(v) : undefined;

export function fitSport(sport: unknown, subSport: unknown): Sport {
  const s = String(sport ?? "");
  const sub = String(subSport ?? "");
  switch (s) {
    case "running":
      if (sub === "treadmill" || sub === "indoorRunning") return "treadmill";
      if (sub === "trail") return "trail_run";
      return "run";
    case "cycling":
      if (sub === "indoorCycling" || sub === "virtualActivity" || sub === "spin") return "virtual_ride";
      if (sub === "mountain" || sub === "downhill" || sub === "eBikeMountain") return "mtb";
      if (sub === "gravelCycling" || sub === "cyclocross") return "gravel_ride";
      if (sub === "eBikeFitness") return "ebike";
      return "ride";
    case "eBiking":
      return "ebike";
    case "walking":
      return "walk";
    case "hiking":
    case "mountaineering":
      return "hike";
    case "swimming":
      return sub === "openWater" ? "open_water_swim" : "swim";
    case "rowing":
      return "row";
    case "fitnessEquipment":
      if (sub === "elliptical") return "elliptical";
      if (sub === "stairClimbing") return "stair";
      if (sub === "indoorRowing") return "row";
      if (sub === "indoorCycling") return "virtual_ride";
      if (sub === "treadmill") return "treadmill";
      return "workout";
    case "training":
      if (sub === "strengthTraining") return "strength";
      if (sub === "yoga") return "yoga";
      if (sub === "pilates") return "pilates";
      if (sub === "hiit" || sub === "cardioTraining") return "hiit";
      return "workout";
    case "hiit":
      return "hiit";
    case "alpineSkiing":
    case "crossCountrySkiing":
    case "snowboarding":
      return "ski";
    default:
      return "other";
  }
}

/** Garmin / Wahoo / Coros / Apple (via export apps) FIT activity files. */
export function parseFit(bytes: Uint8Array, fileName?: string): ParsedActivity {
  const stream = Stream.fromByteArray(Array.from(bytes));
  if (!Decoder.isFIT(stream)) throw new Error("Not a FIT file.");
  const decoder = new Decoder(stream);
  const { messages, errors } = decoder.read({
    applyScaleAndOffset: true,
    expandSubFields: true,
    expandComponents: true,
    convertTypesToStrings: true,
    convertDateTimesToDates: true,
    includeUnknownData: false,
    mergeHeartRates: true,
  });
  const m = messages as Record<string, Mesg[] | undefined>;
  const records = m.recordMesgs ?? [];
  const session = (m.sessionMesgs ?? [])[0];
  const fileId = (m.fileIdMesgs ?? [])[0];
  if (!records.length && !session) {
    throw new Error(errors?.length ? `Could not decode FIT file: ${String(errors[0])}` : "FIT file has no activity data.");
  }

  const sb = new StreamBuilder();
  for (const r of records) {
    const ms = dateMs(r.timestamp);
    if (ms === undefined || !Number.isFinite(ms)) continue;
    const lat = num(r.positionLat);
    const lng = num(r.positionLong);
    sb.add(ms, {
      lat: lat !== undefined ? lat * SEMI_TO_DEG : undefined,
      lng: lng !== undefined ? lng * SEMI_TO_DEG : undefined,
      alt: num(r.enhancedAltitude) ?? num(r.altitude),
      hr: num(r.heartRate),
      cad: num(r.cadence) !== undefined ? num(r.cadence)! + (num(r.fractionalCadence) ?? 0) : undefined,
      pwr: num(r.power),
      dist: num(r.distance),
      spd: num(r.enhancedSpeed) ?? num(r.speed),
      temp: num(r.temperature),
    });
  }

  const streams = sb.length >= 2 ? sb.build() : { t: [] };
  const startMs = sb.startMs ?? dateMs(session?.startTime) ?? dateMs(fileId?.timeCreated);
  if (!startMs || !Number.isFinite(startMs)) throw new Error("FIT file has no valid start time.");

  const laps: ParsedLap[] = (m.lapMesgs ?? []).map((l) => ({
    startOffsetS: Math.max(0, Math.round(((dateMs(l.startTime) ?? startMs) - startMs) / 1000)),
    elapsedS: num(l.totalElapsedTime) ?? 0,
    timerS: num(l.totalTimerTime) ?? null,
    distanceM: num(l.totalDistance) ?? null,
    avgHr: num(l.avgHeartRate) ?? null,
    maxHr: num(l.maxHeartRate) ?? null,
    avgPower: num(l.avgPower) ?? null,
    avgCadence: num(l.avgCadence) ?? null,
    calories: num(l.totalCalories) ?? null,
  }));

  const manufacturer = fileId?.manufacturer ? String(fileId.manufacturer) : null;
  const product = fileId?.garminProduct ?? fileId?.product;
  const device = manufacturer ? `${manufacturer}${product ? ` ${String(product)}` : ""}` : null;

  return {
    sport: fitSport(session?.sport, session?.subSport),
    name: null,
    startTime: new Date(startMs).toISOString(),
    source: "fit",
    sourceFileName: fileName ?? null,
    device,
    externalId: `fit:${startMs}`,
    totals: session
      ? {
          elapsedS: num(session.totalElapsedTime) ?? null,
          timerS: num(session.totalTimerTime) ?? null,
          distanceM: num(session.totalDistance) ?? null,
          calories: num(session.totalCalories) ?? null,
          ascentM: num(session.totalAscent) ?? null,
          descentM: num(session.totalDescent) ?? null,
          avgHr: num(session.avgHeartRate) ?? null,
          maxHr: num(session.maxHeartRate) ?? null,
        }
      : undefined,
    laps: laps.length > 1 ? laps : undefined,
    streams,
  };
}
