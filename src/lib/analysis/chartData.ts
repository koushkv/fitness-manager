import type { Streams } from "./types";
import { simplify } from "./geo";
import { gapFactor } from "./gap";

export interface ChartData {
  /** seconds since start */
  t: number[];
  /** metres (null if activity has no distance) */
  d: (number | null)[] | null;
  lat: (number | null)[] | null;
  lng: (number | null)[] | null;
  alt: (number | null)[] | null;
  hr: (number | null)[] | null;
  /** smoothed speed m/s */
  spd: (number | null)[] | null;
  /** grade adjusted speed m/s */
  gap: (number | null)[] | null;
  cad: (number | null)[] | null;
  pwr: (number | null)[] | null;
  temp: (number | null)[] | null;
  grade: (number | null)[] | null;
  /** full-resolution route simplified at 3 m for drawing */
  route: [number, number][] | null;
}

const r1 = (v: number) => Math.round(v * 10) / 10;

function interp(t: number[], v: (number | null)[] | undefined, at: number, k: number): number | null {
  if (!v) return null;
  const a = v[k - 1];
  const b = v[k];
  if (a === null || a === undefined) return b ?? null;
  if (b === null || b === undefined) return a;
  const dt = t[k] - t[k - 1];
  if (dt > 30) return null;
  const f = dt > 0 ? (at - t[k - 1]) / dt : 0;
  return a + (b - a) * Math.max(0, Math.min(1, f));
}

/** Smoothed, evenly time-sampled series for charts (≤ maxPoints). */
export function buildChartData(s: Streams, opts: { maxPoints?: number; gapApplies: boolean }): ChartData | null {
  const n = s.t.length;
  if (n < 2) return null;
  const maxPoints = opts.maxPoints ?? 1200;
  const T = s.t[n - 1];
  const step = Math.max(1, T / maxPoints);
  const times: number[] = [];
  for (let x = 0; x <= T; x += step) times.push(x);
  if (times[times.length - 1] < T) times.push(T);

  const out: ChartData = {
    t: [],
    d: s.dist ? [] : null,
    lat: s.lat ? [] : null,
    lng: s.lng ? [] : null,
    alt: s.alt ? [] : null,
    hr: s.hr ? [] : null,
    spd: s.dist ? [] : null,
    gap: s.dist && s.alt && opts.gapApplies ? [] : null,
    cad: s.cad ? [] : null,
    pwr: s.pwr ? [] : null,
    temp: s.temp ? [] : null,
    grade: s.dist && s.alt ? [] : null,
    route: null,
  };

  // helpers on raw data
  const distAt = (at: number, k: number) => interp(s.t, s.dist, at, k);
  let k = 1;
  const window = Math.max(10, step); // smoothing window (s) for speed
  let kw = 1;
  let kw2 = 1;
  for (const at of times) {
    while (k < n - 1 && s.t[k] < at) k++;
    out.t.push(Math.round(at));
    const d = distAt(at, k);
    out.d?.push(d === null ? null : r1(d));
    out.lat?.push(s.lat?.[k] ?? s.lat?.[k - 1] ?? null);
    out.lng?.push(s.lng?.[k] ?? s.lng?.[k - 1] ?? null);
    const alt = interp(s.t, s.alt, at, k);
    out.alt?.push(alt === null ? null : r1(alt));
    const hr = interp(s.t, s.hr, at, k);
    out.hr?.push(hr === null ? null : Math.round(hr));
    const cad = interp(s.t, s.cad, at, k);
    out.cad?.push(cad === null ? null : Math.round(cad));
    const tmp = interp(s.t, s.temp, at, k);
    out.temp?.push(tmp === null ? null : r1(tmp));

    // averages over [at - window/2, at + window/2]
    const a = Math.max(0, at - window / 2);
    const b = Math.min(T, at + window / 2);
    while (kw < n - 1 && s.t[kw] < a) kw++;
    while (kw2 < n - 1 && s.t[kw2] < b) kw2++;
    if (out.spd) {
      const da = distAt(a, kw);
      const db = distAt(b, kw2);
      const v = da !== null && db !== null && b > a ? (db - da) / (b - a) : null;
      out.spd.push(v === null ? null : Math.round(v * 1000) / 1000);
      if (out.grade || out.gap) {
        const aa = Math.max(0, at - 15);
        const bb = Math.min(T, at + 15);
        let ka = kw,
          kb = kw2;
        while (ka > 1 && s.t[ka - 1] > aa) ka--;
        while (ka < n - 1 && s.t[ka] < aa) ka++;
        while (kb < n - 1 && s.t[kb] < bb) kb++;
        const d1 = distAt(aa, ka);
        const d2 = distAt(bb, kb);
        const h1 = interp(s.t, s.alt, aa, ka);
        const h2 = interp(s.t, s.alt, bb, kb);
        let g: number | null = null;
        if (d1 !== null && d2 !== null && h1 !== null && h2 !== null && d2 - d1 > 15) g = (h2 - h1) / (d2 - d1);
        out.grade?.push(g === null ? null : Math.round(g * 1000) / 10);
        if (out.gap) out.gap.push(v === null ? null : Math.round(v * gapFactor(g ?? 0) * 1000) / 1000);
      }
    }
    if (out.pwr) {
      let sum = 0,
        cnt = 0;
      for (let j = kw; j <= kw2; j++) {
        const p = s.pwr?.[j];
        if (p !== null && p !== undefined && s.t[j] >= a - 1 && s.t[j] <= b + 1) {
          sum += p;
          cnt++;
        }
      }
      out.pwr.push(cnt ? Math.round(sum / cnt) : null);
    }
  }

  if (s.lat && s.lng) {
    const pts: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const la = s.lat[i];
      const ln = s.lng[i];
      if (la !== null && ln !== null) pts.push([la, ln]);
    }
    out.route = simplify(pts, 3).map(([a, b]) => [Math.round(a * 1e6) / 1e6, Math.round(b * 1e6) / 1e6]);
  }
  return out;
}
