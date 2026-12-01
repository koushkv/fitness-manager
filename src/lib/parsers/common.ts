import type { Streams } from "@/lib/analysis/types";
import type { Sport } from "@/lib/analysis/sports";

type Channel = "lat" | "lng" | "alt" | "hr" | "cad" | "pwr" | "dist" | "spd" | "temp";
const CHANNELS: Channel[] = ["lat", "lng", "alt", "hr", "cad", "pwr", "dist", "spd", "temp"];

/** Accumulates samples keyed by absolute time (ms) and emits aligned Streams. */
export class StreamBuilder {
  private times: number[] = [];
  private data: Record<Channel, (number | null)[]> = {
    lat: [],
    lng: [],
    alt: [],
    hr: [],
    cad: [],
    pwr: [],
    dist: [],
    spd: [],
    temp: [],
  };
  private seen = new Set<Channel>();
  startMs: number | null = null;

  get length() {
    return this.times.length;
  }

  add(ms: number, values: Partial<Record<Channel, number | null | undefined>>) {
    if (this.startMs === null) this.startMs = ms;
    const last = this.times[this.times.length - 1];
    // merge samples with identical timestamp
    if (last !== undefined && ms === last) {
      for (const c of CHANNELS) {
        const v = values[c];
        if (v !== undefined && v !== null && Number.isFinite(v)) {
          this.data[c][this.data[c].length - 1] = v;
          this.seen.add(c);
        }
      }
      return;
    }
    this.times.push(ms);
    for (const c of CHANNELS) {
      const v = values[c];
      const ok = v !== undefined && v !== null && Number.isFinite(v);
      this.data[c].push(ok ? (v as number) : null);
      if (ok) this.seen.add(c);
    }
  }

  build(): Streams {
    // sort by time if needed (some exports are not strictly ordered)
    const idx = this.times.map((_, i) => i);
    let sorted = true;
    for (let i = 1; i < this.times.length; i++) if (this.times[i] < this.times[i - 1]) sorted = false;
    if (!sorted) idx.sort((a, b) => this.times[a] - this.times[b]);
    const t0 = this.times[idx[0]];
    this.startMs = t0;
    const out: Streams = { t: idx.map((i) => Math.round((this.times[i] - t0) / 100) / 10) };
    for (const c of CHANNELS) {
      if (!this.seen.has(c)) continue;
      out[c] = idx.map((i) => this.data[c][i]);
    }
    return out;
  }
}

/** Guess a sport from free text (GPX <type>, TCX Sport, file names, Apple workout types). */
export function sportFromText(text: string | null | undefined): Sport | null {
  if (!text) return null;
  const s = text.toLowerCase();
  if (/trail/.test(s) && /run/.test(s)) return "trail_run";
  if (/treadmill|indoor.?run/.test(s)) return "treadmill";
  if (/virtual|indoor.?(ride|cycl|bike)|zwift|spin/.test(s)) return "virtual_ride";
  if (/mountain.?bik|mtb/.test(s)) return "mtb";
  if (/gravel/.test(s)) return "gravel_ride";
  if (/e-?bike/.test(s)) return "ebike";
  if (/open.?water/.test(s)) return "open_water_swim";
  if (/swim/.test(s)) return "swim";
  if (/hik/.test(s)) return "hike";
  if (/walk/.test(s)) return "walk";
  if (/run|jog/.test(s)) return "run";
  if (/ride|cycl|bik|biking/.test(s)) return "ride";
  if (/row/.test(s)) return "row";
  if (/ellip/.test(s)) return "elliptical";
  if (/stair/.test(s)) return "stair";
  if (/strength|weight|lift/.test(s)) return "strength";
  if (/hiit|interval training/.test(s)) return "hiit";
  if (/yoga/.test(s)) return "yoga";
  if (/pilates/.test(s)) return "pilates";
  if (/ski/.test(s)) return "ski";
  // Strava GPX numeric types: 1 = ride, 9 = run, 10 = walk, 4 = hike
  if (/^\d+$/.test(s)) {
    const map: Record<string, Sport> = { "1": "ride", "9": "run", "10": "walk", "4": "hike" };
    return map[s] ?? null;
  }
  return null;
}
