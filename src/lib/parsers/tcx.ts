import type { ParsedActivity, ParsedLap } from "@/lib/analysis/types";
import { scanXml } from "./xml";
import { sportFromText, StreamBuilder } from "./common";

/** Garmin Training Center XML (TCX) v2 incl. ActivityExtension v2 (Speed, Watts, RunCadence). */
export function parseTcx(text: string, fileName?: string): ParsedActivity {
  const sb = new StreamBuilder();
  const stack: string[] = [];
  let sportAttr: string | null = null;
  let device: string | null = null;
  let notes: string | null = null;
  let activities = 0;
  const laps: (ParsedLap & { startMs: number })[] = [];
  let lap: (ParsedLap & { startMs: number }) | null = null;
  let tp: Record<string, number | string> | null = null;
  let totalCalories = 0;
  let anyCalories = false;

  scanXml(text, {
    open(tag, attrs) {
      stack.push(tag);
      if (tag === "Activity") {
        activities++;
        if (activities === 1) sportAttr = attrs.Sport ?? null;
      }
      if (activities > 1) return; // only the first activity in multi-activity files
      if (tag === "Lap") {
        const ms = Date.parse(attrs.StartTime ?? "");
        lap = { startMs: ms, startOffsetS: 0, elapsedS: 0 };
      } else if (tag === "Trackpoint") tp = {};
    },
    close(tag) {
      stack.pop();
      if (activities > 1) return;
      if (tag === "Trackpoint" && tp) {
        const ms = Date.parse(String(tp.Time ?? ""));
        if (Number.isFinite(ms)) {
          const num = (k: string) => (tp![k] !== undefined ? Number(tp![k]) : undefined);
          sb.add(ms, {
            lat: num("LatitudeDegrees"),
            lng: num("LongitudeDegrees"),
            alt: num("AltitudeMeters"),
            dist: num("DistanceMeters"),
            hr: num("hr"),
            cad: num("Cadence") ?? num("RunCadence"),
            pwr: num("Watts"),
            spd: num("Speed"),
          });
        }
        tp = null;
      } else if (tag === "Lap" && lap) {
        laps.push(lap);
        lap = null;
      }
    },
    text(t) {
      if (activities > 1) return;
      const tag = stack[stack.length - 1];
      const parent = stack[stack.length - 2];
      const v = t.trim();
      if (tp) {
        if (tag === "Value" && parent === "HeartRateBpm") tp.hr = v;
        else tp[tag] = v;
        return;
      }
      if (lap && parent === "Lap") {
        const n = Number(v);
        if (tag === "TotalTimeSeconds") lap.timerS = n;
        else if (tag === "DistanceMeters") lap.distanceM = n;
        else if (tag === "Calories") {
          lap.calories = n;
          totalCalories += n;
          anyCalories = true;
        } else if (tag === "Cadence") lap.avgCadence = n;
      } else if (lap && tag === "Value" && parent === "AverageHeartRateBpm") lap.avgHr = Number(v);
      else if (lap && tag === "Value" && parent === "MaximumHeartRateBpm") lap.maxHr = Number(v);
      else if (tag === "Name" && parent === "Creator") device = v;
      else if (tag === "Notes" && parent === "Activity") notes = v;
    },
  });

  if (sb.length < 2 && laps.length === 0) throw new Error("No trackpoints found in TCX file.");
  const streams = sb.length ? sb.build() : { t: [] };
  const startMs = sb.startMs ?? laps[0]?.startMs;
  if (!startMs || !Number.isFinite(startMs)) throw new Error("TCX file has no valid start time.");

  const parsedLaps: ParsedLap[] = laps.map((l) => ({
    startOffsetS: Math.max(0, Math.round((l.startMs - startMs) / 1000)),
    elapsedS: l.timerS ?? 0,
    timerS: l.timerS ?? null,
    distanceM: l.distanceM ?? null,
    avgHr: l.avgHr ?? null,
    maxHr: l.maxHr ?? null,
    avgCadence: l.avgCadence ?? null,
    calories: l.calories ?? null,
  }));
  const timerS = laps.reduce((a, l) => a + (l.timerS ?? 0), 0);
  const distanceM = laps.reduce((a, l) => a + (l.distanceM ?? 0), 0);

  return {
    sport: sportFromText(sportAttr === "Other" ? (notes ?? fileName) : sportAttr) ?? sportFromText(fileName) ?? "run",
    name: null,
    startTime: new Date(startMs).toISOString(),
    source: "tcx",
    sourceFileName: fileName ?? null,
    device,
    externalId: `tcx:${startMs}`,
    totals: {
      timerS: timerS || null,
      distanceM: distanceM || null,
      calories: anyCalories ? totalCalories : null,
    },
    laps: parsedLaps.length > 1 ? parsedLaps : undefined,
    streams,
  };
}
