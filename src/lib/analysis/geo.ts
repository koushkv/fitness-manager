const R = 6371008.8; // mean Earth radius (m), IUGG

const toRad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in metres between two WGS84 points. */
export function haversine(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function isValidLatLng(lat: number | null | undefined, lng: number | null | undefined): boolean {
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

/** Google encoded polyline algorithm (precision 1e5). */
export function encodePolyline(points: [number, number][]): string {
  let out = "";
  let prevLat = 0;
  let prevLng = 0;
  for (const [lat, lng] of points) {
    const la = Math.round(lat * 1e5);
    const ln = Math.round(lng * 1e5);
    out += encodeSigned(la - prevLat) + encodeSigned(ln - prevLng);
    prevLat = la;
    prevLng = ln;
  }
  return out;
}

function encodeSigned(value: number): string {
  let v = value < 0 ? ~(value << 1) : value << 1;
  let out = "";
  while (v >= 0x20) {
    out += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
    v >>= 5;
  }
  out += String.fromCharCode(v + 63);
  return out;
}

export function decodePolyline(str: string): [number, number][] {
  const points: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < str.length) {
    let result = 0;
    let shift = 0;
    let b: number;
    do {
      b = str.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && index < str.length);
    lat += result & 1 ? ~(result >> 1) : result >> 1;
    result = 0;
    shift = 0;
    do {
      b = str.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && index < str.length);
    lng += result & 1 ? ~(result >> 1) : result >> 1;
    points.push([lat / 1e5, lng / 1e5]);
  }
  return points;
}

/**
 * Ramer–Douglas–Peucker simplification with tolerance in metres
 * (local equirectangular projection; accurate for activity-scale tracks).
 */
export function simplify(points: [number, number][], toleranceM: number): [number, number][] {
  if (points.length <= 2) return points.slice();
  const lat0 = toRad(points[0][0]);
  const kx = Math.cos(lat0) * R * (Math.PI / 180);
  const ky = R * (Math.PI / 180);
  const xy = points.map(([la, ln]) => [ln * kx, la * ky] as const);
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  const tol2 = toleranceM * toleranceM;
  while (stack.length) {
    const [s, e] = stack.pop()!;
    let maxD = -1;
    let idx = -1;
    const [x1, y1] = xy[s];
    const [x2, y2] = xy[e];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len2 = dx * dx + dy * dy;
    for (let i = s + 1; i < e; i++) {
      const [x, y] = xy[i];
      let d2: number;
      if (len2 === 0) {
        d2 = (x - x1) ** 2 + (y - y1) ** 2;
      } else {
        const tt = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len2));
        d2 = (x - (x1 + tt * dx)) ** 2 + (y - (y1 + tt * dy)) ** 2;
      }
      if (d2 > maxD) {
        maxD = d2;
        idx = i;
      }
    }
    if (maxD > tol2 && idx > 0) {
      keep[idx] = 1;
      stack.push([s, idx], [idx, e]);
    }
  }
  const out: [number, number][] = [];
  for (let i = 0; i < points.length; i++) if (keep[i]) out.push(points[i]);
  return out;
}

/** Resample a track to `n` points evenly spaced along its length. */
export function resampleByDistance(points: [number, number][], n: number): [number, number][] {
  if (points.length === 0) return [];
  if (points.length === 1) return Array.from({ length: n }, () => points[0]);
  const cum: number[] = [0];
  for (let i = 1; i < points.length; i++) {
    cum.push(cum[i - 1] + haversine(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]));
  }
  const total = cum[cum.length - 1];
  const out: [number, number][] = [];
  let j = 1;
  for (let k = 0; k < n; k++) {
    const target = (total * k) / (n - 1);
    while (j < cum.length - 1 && cum[j] < target) j++;
    const d0 = cum[j - 1];
    const d1 = cum[j];
    const f = d1 > d0 ? (target - d0) / (d1 - d0) : 0;
    const [a0, b0] = points[j - 1];
    const [a1, b1] = points[j];
    out.push([a0 + (a1 - a0) * f, b0 + (b1 - b0) * f]);
  }
  return out;
}

/** Mean point-to-point distance between two equally-sized fingerprints (metres). */
export function fingerprintDistance(a: [number, number][], b: [number, number][]): number {
  if (a.length !== b.length || a.length === 0) return Infinity;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += haversine(a[i][0], a[i][1], b[i][0], b[i][1]);
  return sum / a.length;
}

export function bounds(points: [number, number][]): [[number, number], [number, number]] | null {
  if (!points.length) return null;
  let minLat = Infinity,
    minLng = Infinity,
    maxLat = -Infinity,
    maxLng = -Infinity;
  for (const [la, ln] of points) {
    if (la < minLat) minLat = la;
    if (la > maxLat) maxLat = la;
    if (ln < minLng) minLng = ln;
    if (ln > maxLng) maxLng = ln;
  }
  return [
    [minLat, minLng],
    [maxLat, maxLng],
  ];
}
