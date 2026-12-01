import type { Streams } from "./types";
import type { Zone } from "./hr";

/**
 * Running pace zones relative to threshold pace (Joe Friel's run pace zones,
 * expressed as % of threshold pace time per km: larger % = slower).
 */
export function paceZones(thresholdSpeed: number | null): Zone[] | null {
  if (!thresholdSpeed) return null;
  // bounds in % of threshold pace (time); convert to speed bounds (m/s)
  const defs: [string, number][] = [
    ["Recovery", 1.29],
    ["Endurance", 1.14],
    ["Tempo", 1.06],
    ["Threshold", 0.99],
    ["VO2max", 0.9],
  ];
  const zones: Zone[] = [];
  let lo = 0;
  defs.forEach(([name, pct], i) => {
    const hi = thresholdSpeed / pct;
    zones.push({ index: i + 1, name, min: lo, max: hi });
    lo = hi;
  });
  zones.push({ index: 6, name: "Anaerobic", min: lo, max: Infinity });
  return zones;
}

/** Seconds spent in each speed zone while moving, using ~10 s smoothed speed. */
export function speedZoneTimes(s: Streams, zones: Zone[], minMovingSpeed: number): number[] {
  const out = zones.map(() => 0);
  const dist = s.dist;
  if (!dist) return out;
  const n = s.t.length;
  let j = 0;
  for (let i = 1; i < n; i++) {
    const dt = s.t[i] - s.t[i - 1];
    if (dt <= 0 || dt > 30) continue;
    while (j < i && s.t[i] - s.t[j] > 10) j++;
    const span = s.t[i] - s.t[j];
    const d1 = dist[i];
    const d0 = dist[j];
    if (span <= 0 || d1 === null || d0 === null) continue;
    const v = (d1 - d0) / span;
    if (v < minMovingSpeed) continue;
    const z = zones.findIndex((zz) => v >= zz.min && v < zz.max);
    if (z >= 0) out[z] += dt;
  }
  return out;
}
