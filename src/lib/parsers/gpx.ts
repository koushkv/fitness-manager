import type { ParsedActivity, Streams } from "@/lib/analysis/types";
import type { Sport } from "@/lib/analysis/sports";
import { scanXml } from "./xml";
import { sportFromText, StreamBuilder } from "./common";

/**
 * GPX 1.0/1.1 tracks, including Garmin TrackPointExtension (hr, cad, atemp),
 * power extensions, and Apple Health workout-route extensions (speed).
 */
export function parseGpx(text: string, fileName?: string): ParsedActivity {
  const sb = new StreamBuilder();
  const stack: string[] = [];
  let name: string | null = null;
  let typeText: string | null = null;
  let creator: string | null = null;
  let pt: {
    lat: number;
    lng: number;
    ele?: number;
    time?: string;
    hr?: number;
    cad?: number;
    pwr?: number;
    temp?: number;
    spd?: number;
  } | null = null;
  let segBreak = false;
  let routeOnly = false;

  scanXml(text, {
    open(tag, attrs) {
      stack.push(tag);
      if (tag === "gpx") creator = attrs.creator ?? null;
      else if (tag === "trkpt") {
        pt = { lat: Number(attrs.lat), lng: Number(attrs.lon) };
      } else if (tag === "trkseg") segBreak = sb.length > 0;
      else if (tag === "rtept" || tag === "rte") routeOnly = true;
    },
    close(tag) {
      stack.pop();
      if (tag === "trkpt" && pt) {
        if (pt.time) {
          const ms = Date.parse(pt.time);
          if (Number.isFinite(ms)) {
            sb.add(ms, {
              lat: pt.lat,
              lng: pt.lng,
              alt: pt.ele,
              hr: pt.hr,
              cad: pt.cad,
              pwr: pt.pwr,
              temp: pt.temp,
              spd: pt.spd,
            });
          }
        }
        if (segBreak) segBreak = false;
        pt = null;
      }
    },
    text(t) {
      const tag = stack[stack.length - 1];
      const parent = stack[stack.length - 2];
      if (pt) {
        const v = Number(t.trim());
        switch (tag) {
          case "ele":
            pt.ele = v;
            break;
          case "time":
            pt.time = t.trim();
            break;
          case "hr":
          case "heartrate":
            pt.hr = v;
            break;
          case "cad":
          case "cadence":
            pt.cad = v;
            break;
          case "power":
          case "PowerInWatts":
          case "watts":
            pt.pwr = v;
            break;
          case "atemp":
          case "temp":
            pt.temp = v;
            break;
          case "speed":
            pt.spd = v;
            break;
        }
        return;
      }
      if (tag === "name" && (parent === "trk" || (parent === "metadata" && !name))) name = t.trim();
      else if (tag === "type" && parent === "trk") typeText = t.trim();
    },
  });

  if (sb.length < 2) {
    if (routeOnly) throw new Error("This GPX contains a planned route without timestamps, not a recorded activity.");
    throw new Error("No timestamped track points found in GPX file.");
  }
  const streams: Streams = sb.build();
  const sport: Sport = sportFromText(typeText) ?? sportFromText(name) ?? sportFromText(fileName) ?? "run";
  return {
    sport,
    name,
    startTime: new Date(sb.startMs!).toISOString(),
    source: "gpx",
    sourceFileName: fileName ?? null,
    device: creator,
    externalId: `gpx:${sb.startMs}`,
    streams,
  };
}
