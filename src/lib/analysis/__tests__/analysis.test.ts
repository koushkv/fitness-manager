import { describe, expect, it } from "vitest";
import { decodePolyline, encodePolyline, haversine, simplify } from "../geo";
import { danielsFraction, predictRaceTime, riegel, trainingPaces, vdot, estimateVo2maxFromWindows } from "../vo2";
import { computeBestEfforts, elevationGainLoss, summarize, RUN_BEST_EFFORTS } from "../summarize";
import { banisterTrimp, hrZones, timeInZones, tanakaMaxHr } from "../hr";
import { normalizedPower, powerCurve, tss } from "../power";
import { activityLoad, dailyLoadForTargetCtl, fitnessSeries } from "../load";
import { estimate1RM } from "../strength";
import { projectTrend, trendWeights } from "../projection";
import { gapFactor } from "../gap";
import { keytelKcalPerMin, mifflinStJeor } from "../calories";
import { linearRegression, lttbIndices } from "../stats";
import type { ParsedActivity } from "../types";

const M_PER_DEG_LAT = 111195; // approx metres per degree latitude for R=6371008.8

function syntheticRun(opts: { seconds: number; speed: number; hr?: number; climbPerS?: number; pauseAt?: number; pauseLen?: number }): ParsedActivity {
  const t: number[] = [];
  const lat: number[] = [];
  const lng: number[] = [];
  const alt: number[] = [];
  const hr: number[] = [];
  let pos = 0;
  let clock = 0;
  for (let i = 0; i <= opts.seconds; i++) {
    if (opts.pauseAt !== undefined && i === opts.pauseAt) clock += opts.pauseLen ?? 0;
    t.push(clock);
    lat.push(51.5 + pos / M_PER_DEG_LAT);
    lng.push(-0.12);
    alt.push(10 + (opts.climbPerS ?? 0) * i);
    hr.push(opts.hr ?? 150);
    pos += opts.speed;
    clock += 1;
  }
  return {
    sport: "run",
    startTime: "2026-06-01T07:00:00Z",
    source: "gpx",
    streams: { t, lat, lng, alt, hr },
  };
}

describe("geo", () => {
  it("haversine matches a known distance (London → Paris ≈ 343.5 km)", () => {
    const d = haversine(51.5074, -0.1278, 48.8566, 2.3522);
    expect(d / 1000).toBeGreaterThan(343);
    expect(d / 1000).toBeLessThan(344.5);
  });
  it("polyline round-trips", () => {
    const pts: [number, number][] = [
      [38.5, -120.2],
      [40.7, -120.95],
      [43.252, -126.453],
    ];
    const enc = encodePolyline(pts);
    expect(enc).toBe("_p~iF~ps|U_ulLnnqC_mqNvxq`@"); // Google's documented example
    expect(decodePolyline(enc)).toEqual(pts);
  });
  it("simplify keeps endpoints and drops collinear points", () => {
    const pts: [number, number][] = Array.from({ length: 100 }, (_, i) => [51 + i * 1e-4, 0]);
    const s = simplify(pts, 1);
    expect(s.length).toBe(2);
  });
});

describe("Daniels VDOT", () => {
  it("5K in 19:57 ≈ VDOT 50 (Daniels' tables)", () => {
    expect(vdot(5000, 19 * 60 + 57)!).toBeCloseTo(50, 0);
  });
  it("marathon in 3:10:49 ≈ VDOT 50", () => {
    expect(vdot(42195, 3 * 3600 + 10 * 60 + 49)!).toBeCloseTo(50, 0);
  });
  it("predictRaceTime inverts vdot", () => {
    const v = vdot(10000, 2400)!;
    expect(predictRaceTime(v, 10000)!).toBeCloseTo(2400, 0);
  });
  it("fraction at ~11 minutes is ≈100% VO2max", () => {
    expect(danielsFraction(11)).toBeCloseTo(1.0, 2);
  });
  it("threshold pace at VDOT 50 ≈ 4:15/km and interval ≈ 3:50/km", () => {
    const p = trainingPaces(50);
    expect(1000 / p.threshold).toBeGreaterThan(250);
    expect(1000 / p.threshold).toBeLessThan(260);
    expect(1000 / p.interval).toBeGreaterThan(226);
    expect(1000 / p.interval).toBeLessThan(234);
  });
  it("riegel", () => {
    expect(riegel(1200, 5000, 10000)).toBeCloseTo(1200 * 2 ** 1.06, 6);
  });
});

describe("HR", () => {
  it("tanaka", () => expect(tanakaMaxHr(40)).toBe(180));
  it("zones by %max", () => {
    const z = hrZones({ method: "max", maxHr: 200 })!;
    expect(z.map((x) => x.min)).toEqual([0, 120, 140, 160, 180]);
    expect(timeInZones([[130, 60], [185, 30]], z)).toEqual([0, 60, 0, 0, 30]);
  });
  it("Banister TRIMP for 60 min at HRr 0.5 (male)", () => {
    // HRr=0.5 → 60*0.5*0.64*e^(0.96)
    const v = banisterTrimp([[120, 3600]], 190, 50, "male");
    expect(v).toBeCloseTo(60 * 0.5 * 0.64 * Math.exp(0.96), 6);
  });
});

describe("power", () => {
  it("NP of constant power equals that power", () => {
    expect(normalizedPower(new Array(600).fill(200))!).toBeCloseTo(200, 6);
  });
  it("NP exceeds average for variable power", () => {
    const s = Array.from({ length: 1200 }, (_, i) => (Math.floor(i / 60) % 2 ? 300 : 100));
    expect(normalizedPower(s)!).toBeGreaterThan(200);
  });
  it("power curve finds best 1-minute effort", () => {
    const s = new Array(600).fill(100);
    for (let i = 300; i < 360; i++) s[i] = 400;
    const c = powerCurve(s);
    expect(c.find(([d]) => d === 60)![1]).toBe(400);
    expect(c.find(([d]) => d === 600)![1]).toBe(130);
  });
  it("TSS: one hour at FTP = 100", () => {
    expect(tss(3600, 250, 250)).toBeCloseTo(100, 6);
  });
});

describe("summarize", () => {
  it("computes distance, moving time, splits and best efforts for a steady run", () => {
    const run = syntheticRun({ seconds: 2600, speed: 4, hr: 150 });
    const { summary } = summarize(run);
    expect(summary.distanceM).toBeGreaterThan(10390);
    expect(summary.distanceM).toBeLessThan(10410);
    expect(summary.movingS).toBe(2600);
    expect(summary.avgSpeed!).toBeCloseTo(4, 1);
    const fiveK = summary.bestEfforts.find((e) => e.key === "5k")!;
    expect(fiveK.elapsedS).toBeCloseTo(1250, -1);
    expect(summary.splitsMetric!.length).toBe(11);
    expect(summary.splitsMetric![0].elapsedS).toBeCloseTo(250, -1);
    const sumSplitDist = summary.splitsMetric!.reduce((a, s) => a + s.distanceM, 0);
    expect(sumSplitDist).toBeCloseTo(summary.distanceM, -1);
    expect(summary.hrHistogram).toEqual([[150, 2600]]);
    expect(summary.avgHr).toBe(150);
    expect(summary.polyline).toBeTruthy();
    expect(summary.fingerprint!.length).toBe(32);
    expect(summary.steadyWindows!.length).toBeGreaterThan(30);
    // flat route: GAP == actual speed
    expect(summary.gapSpeed!).toBeCloseTo(summary.avgSpeed!, 3);
  });

  it("excludes pauses from moving time", () => {
    const run = syntheticRun({ seconds: 1200, speed: 3, pauseAt: 600, pauseLen: 300 });
    const { summary } = summarize(run);
    expect(summary.elapsedS).toBe(1500);
    expect(summary.movingS).toBeLessThanOrEqual(1201);
    expect(summary.movingS).toBeGreaterThanOrEqual(1199);
  });

  it("uphill raises grade-adjusted pace above actual", () => {
    const run = syntheticRun({ seconds: 1200, speed: 3, climbPerS: 0.15 }); // 5% grade
    const { summary } = summarize(run);
    expect(summary.gapSpeed!).toBeGreaterThan(summary.avgSpeed! * 1.1);
    expect(summary.elevationGainM!).toBeGreaterThan(170);
    expect(summary.elevationGainM!).toBeLessThan(182);
  });

  it("drops GPS spikes", () => {
    const run = syntheticRun({ seconds: 600, speed: 3 });
    run.streams.lat![300] = 52.5; // 100 km jump
    const { summary } = summarize(run);
    expect(summary.distanceM).toBeLessThan(1900);
    expect(summary.distanceM).toBeGreaterThan(1700);
  });

  it("handles activities without streams", () => {
    const { summary } = summarize({
      sport: "strength",
      startTime: "2026-01-01T00:00:00Z",
      source: "manual",
      totals: { elapsedS: 3600, timerS: 3000 },
      streams: { t: [] },
    });
    expect(summary.movingS).toBe(3000);
    expect(summary.distanceM).toBe(0);
  });
});

describe("best efforts", () => {
  it("finds the fastest 1K inside a run with a fast middle section", () => {
    const t: number[] = [];
    const d: number[] = [];
    let dist = 0;
    for (let i = 0; i <= 1000; i++) {
      t.push(i);
      d.push(dist);
      dist += i >= 400 && i < 600 ? 5 : 3; // 200 s at 5 m/s = 1000 m
    }
    const be = computeBestEfforts(t, d, RUN_BEST_EFFORTS.filter((e) => e.key === "1k"));
    expect(be[0].elapsedS).toBeCloseTo(200, 0);
    expect(be[0].startOffsetS).toBe(400);
  });
});

describe("elevation", () => {
  it("ignores noise below threshold", () => {
    const alt = Array.from({ length: 1000 }, (_, i) => 100 + (i % 2 ? 1 : -1) * 0.8);
    expect(elevationGainLoss(alt, 2).gain).toBe(0);
  });
});

describe("GAP (Minetti)", () => {
  it("is 1 on the flat and > 1 uphill", () => {
    expect(gapFactor(0)).toBeCloseTo(1, 6);
    expect(gapFactor(0.1)).toBeGreaterThan(1.5);
    expect(gapFactor(-0.1)).toBeLessThan(1);
  });
});

describe("VO2max from steady windows", () => {
  it("returns plausible values and rejects too-easy windows", () => {
    // 3.33 m/s (5:00/km) at 160 bpm with HRmax 190, rest 50 → f=0.786
    const w = Array.from({ length: 10 }, () => [3.333, 160, 60] as [number, number, number]);
    const r = estimateVo2maxFromWindows(w, 190, 50)!;
    const expected = 3.5 + (0.2 * 3.333 * 60) / ((160 - 50) / 140);
    expect(r.value).toBeCloseTo(expected, 3);
    expect(estimateVo2maxFromWindows([[2.5, 100, 600]], 190, 50)).toBeNull();
  });
});

describe("load & fitness", () => {
  it("hrTSS: one hour at LTHR = 100", () => {
    const r = activityLoad(
      { sport: "run", movingS: 3600, hrHistogram: [[170, 3600]], normalizedPower: null, ngpSpeed: null, rpe: null },
      { maxHr: 190, restingHr: 50, lthr: 170, ftp: null, thresholdSpeed: null, sex: "male" },
    )!;
    expect(r.source).toBe("heart_rate");
    expect(r.load).toBeCloseTo(100, 6);
  });
  it("prefers power for rides when FTP is set", () => {
    const r = activityLoad(
      { sport: "ride", movingS: 3600, hrHistogram: [[150, 3600]], normalizedPower: 200, ngpSpeed: null, rpe: null },
      { maxHr: 190, restingHr: 50, lthr: null, ftp: 250, thresholdSpeed: null, sex: null },
    )!;
    expect(r.source).toBe("power");
    expect(r.load).toBeCloseTo(64, 6);
  });
  it("falls back to RPE and returns null with no data", () => {
    const base = { sport: "strength" as const, movingS: 3600, hrHistogram: null, normalizedPower: null, ngpSpeed: null };
    const phys = { maxHr: null, restingHr: null, lthr: null, ftp: null, thresholdSpeed: null, sex: null };
    expect(activityLoad({ ...base, rpe: 8 }, phys)!.load).toBe(100);
    expect(activityLoad({ ...base, rpe: null }, phys)).toBeNull();
  });
  it("CTL converges to a constant daily load", () => {
    const days = Array.from({ length: 400 }, (_, i) => ({ date: String(i), load: 50 }));
    const s = fitnessSeries(days);
    expect(s[s.length - 1].ctl).toBeCloseTo(50, 1);
    expect(s[s.length - 1].atl).toBeCloseTo(50, 3);
  });
  it("dailyLoadForTargetCtl is consistent with the EWMA", () => {
    const L = dailyLoadForTargetCtl(40, 60, 42);
    const s = fitnessSeries(Array.from({ length: 42 }, (_, i) => ({ date: String(i), load: L })), 42, 7, { ctl: 40, atl: 40 });
    expect(s[41].ctl).toBeCloseTo(60, 6);
  });
});

describe("strength", () => {
  it("1RM", () => {
    expect(estimate1RM(100, 1)!.value).toBe(100);
    const r = estimate1RM(100, 5)!;
    // Epley 116.7, Brzycki 112.5
    expect(r.value).toBeCloseTo((116.6667 + 112.5) / 2, 2);
    expect(estimate1RM(50, 20)!.reliable).toBe(false);
  });
});

describe("projection", () => {
  it("projects a linear trend and estimates target date", () => {
    const day = 86400000;
    const now = Date.UTC(2026, 5, 30);
    const pts = Array.from({ length: 30 }, (_, i) => ({ t: now - (29 - i) * day, v: 80 - i * 0.1 }));
    const p = projectTrend(pts, { target: 77, now })!;
    expect(p.slopePerWeek).toBeCloseTo(-0.7, 6);
    expect(p.current).toBeCloseTo(77.1, 6);
    expect(p.targetReachable).toBe(true);
    expect((p.targetDate! - now) / day).toBeCloseTo(1, 3);
  });
  it("trend weight smooths", () => {
    const tw = trendWeights([
      { date: "2026-01-01", weight: 80 },
      { date: "2026-01-02", weight: 82 },
    ]);
    expect(tw[1].trend).toBeCloseTo(80.2, 6);
  });
  it("needs enough data", () => {
    expect(projectTrend([{ t: 0, v: 1 }], {})).toBeNull();
  });
});

describe("misc", () => {
  it("Keytel male at 150 bpm", () => {
    const v = keytelKcalPerMin(150, 75, 35, "male");
    expect(v).toBeCloseTo((-55.0969 + 0.6309 * 150 + 0.1988 * 75 + 0.2017 * 35) / 4.184, 6);
  });
  it("Mifflin-St Jeor", () => {
    expect(mifflinStJeor(80, 180, 30, "male")).toBe(800 + 1125 - 150 + 5);
  });
  it("regression", () => {
    const r = linearRegression([0, 1, 2, 3], [1, 3, 5, 7])!;
    expect(r.slope).toBeCloseTo(2, 9);
    expect(r.r2).toBeCloseTo(1, 9);
  });
  it("lttb keeps endpoints", () => {
    const xs = Array.from({ length: 1000 }, (_, i) => i);
    const idx = lttbIndices(xs, xs.map((x) => Math.sin(x / 20)), 100);
    expect(idx.length).toBe(100);
    expect(idx[0]).toBe(0);
    expect(idx[99]).toBe(999);
  });
});
