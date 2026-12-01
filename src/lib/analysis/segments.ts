import { fingerprintDistance, haversine, resampleByDistance } from "./geo";
import type { Streams } from "./types";

export interface SegmentGeometry {
  startLat: number;
  startLng: number;
  endLat: number;
  endLng: number;
  distanceM: number;
  fingerprint: [number, number][];
}

export interface SegmentMatch {
  startIdx: number;
  endIdx: number;
  startOffsetS: number;
  elapsedS: number;
  avgHr: number | null;
  avgPower: number | null;
}

const ENDPOINT_RADIUS = 35; // metres
const PATH_TOLERANCE = 40; // mean deviation (m) allowed between the effort path and the segment

/** Closest approach (index) within each pass through a radius around a point. */
function passes(lat: (number | null)[], lng: (number | null)[], pLat: number, pLng: number, from: number) {
  const out: number[] = [];
  let bestIdx = -1;
  let bestD = Infinity;
  for (let i = from; i < lat.length; i++) {
    const la = lat[i];
    const ln = lng[i];
    if (la === null || ln === null) continue;
    const d = haversine(la, ln, pLat, pLng);
    if (d <= ENDPOINT_RADIUS) {
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
      }
    } else if (bestIdx !== -1 && d > ENDPOINT_RADIUS * 2) {
      out.push(bestIdx);
      bestIdx = -1;
      bestD = Infinity;
    }
  }
  if (bestIdx !== -1) out.push(bestIdx);
  return out;
}

/** Find all non-overlapping efforts on a segment within an activity's streams. */
export function findSegmentEfforts(s: Streams, seg: SegmentGeometry): SegmentMatch[] {
  if (!s.lat || !s.lng || !s.dist || s.t.length < 2) return [];
  const lat = s.lat;
  const lng = s.lng;
  const dist = s.dist as (number | null)[];
  const starts = passes(lat, lng, seg.startLat, seg.startLng, 0);
  const out: SegmentMatch[] = [];
  let after = 0;
  for (const si of starts) {
    if (si < after) continue;
    const ds = dist[si];
    if (ds === null) continue;
    const ends = passes(lat, lng, seg.endLat, seg.endLng, si + 1);
    for (const ei of ends) {
      const de = dist[ei];
      if (de === null) continue;
      const covered = de - ds;
      if (covered < seg.distanceM * 0.85) continue;
      if (covered > seg.distanceM * 1.25) break;
      const pts: [number, number][] = [];
      for (let k = si; k <= ei; k++) if (lat[k] !== null && lng[k] !== null) pts.push([lat[k]!, lng[k]!]);
      if (pts.length < 2) continue;
      const fp = resampleByDistance(pts, seg.fingerprint.length);
      if (fingerprintDistance(fp, seg.fingerprint) > PATH_TOLERANCE) continue;
      let hrS = 0,
        hrW = 0,
        pS = 0,
        pW = 0;
      for (let k = si + 1; k <= ei; k++) {
        const dt = s.t[k] - s.t[k - 1];
        if (dt <= 0 || dt > 30) continue;
        const h = s.hr?.[k];
        if (h !== null && h !== undefined) {
          hrS += h * dt;
          hrW += dt;
        }
        const p = s.pwr?.[k];
        if (p !== null && p !== undefined) {
          pS += p * dt;
          pW += dt;
        }
      }
      out.push({
        startIdx: si,
        endIdx: ei,
        startOffsetS: Math.round(s.t[si]),
        elapsedS: Math.round((s.t[ei] - s.t[si]) * 10) / 10,
        avgHr: hrW ? Math.round((hrS / hrW) * 10) / 10 : null,
        avgPower: pW ? Math.round((pS / pW) * 10) / 10 : null,
      });
      after = ei;
      break;
    }
  }
  return out;
}

/** Does a (decoded, simplified) route pass near both segment endpoints? Cheap pre-filter. */
export function routeTouches(points: [number, number][], seg: SegmentGeometry, radius = 80): boolean {
  let nearStart = false;
  let nearEnd = false;
  for (const [la, ln] of points) {
    if (!nearStart && haversine(la, ln, seg.startLat, seg.startLng) < radius) nearStart = true;
    if (!nearEnd && haversine(la, ln, seg.endLat, seg.endLng) < radius) nearEnd = true;
    if (nearStart && nearEnd) return true;
  }
  return false;
}
