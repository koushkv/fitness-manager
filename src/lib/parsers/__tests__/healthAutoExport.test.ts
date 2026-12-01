import { describe, expect, it } from "vitest";
import { parseHealthAutoExport } from "../healthAutoExport";
import { summarize } from "@/lib/analysis/summarize";

const pad = (n: number) => String(n).padStart(2, "0");
/** "yyyy-MM-dd HH:mm:ss -0800" for a UTC epoch, rendered in UTC-8 */
function pst(ms: number) {
  const d = new Date(ms - 8 * 3600000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} -0800`;
}

describe("Health Auto Export – workouts v2", () => {
  const start = Date.UTC(2026, 1, 6, 15, 0, 0); // 07:00 PST
  const route = Array.from({ length: 1801 }, (_, i) => ({
    latitude: 37.7749 + (i * 3) / 111195,
    longitude: -122.4194,
    altitude: 50.5,
    course: 0,
    courseAccuracy: 5,
    horizontalAccuracy: 5,
    verticalAccuracy: 4,
    timestamp: pst(start + i * 1000),
    speed: 3,
    speedAccuracy: 0.5,
  }));
  const heartRateData = Array.from({ length: 1801 }, (_, i) => ({
    date: pst(start + i * 1000),
    Min: 148,
    Avg: 150,
    Max: 152,
    units: "count/min",
    source: "Apple Watch",
  }));
  const body = {
    data: {
      workouts: [
        {
          id: "550e8400-e29b-41d4-a716-446655440000",
          name: "Outdoor Run",
          start: pst(start),
          end: pst(start + 1800 * 1000),
          duration: 1800,
          source: { name: "Workout", identifier: "com.apple.workout" },
          location: "Outdoor",
          isIndoor: false,
          activeEnergyBurned: { qty: 350, units: "kcal" },
          distance: { qty: 3.356, units: "mi" },
          elevationUp: { qty: 39.37, units: "ft" },
          heartRate: { min: { qty: 120, units: "count/min" }, avg: { qty: 150, units: "count/min" }, max: { qty: 175, units: "count/min" } },
          heartRateData,
          stepCount: Array.from({ length: 30 }, (_, i) => ({ date: pst(start + i * 60000), qty: 170, units: "count", source: "Apple Watch" })),
          route,
        },
      ],
      metrics: [],
    },
  };

  it("maps totals, route and heart rate", () => {
    const r = parseHealthAutoExport(body);
    expect(r.workouts).toHaveLength(1);
    const w = r.workouts[0];
    expect(w.sport).toBe("run");
    expect(w.externalId).toBe("hae:550e8400-e29b-41d4-a716-446655440000");
    expect(w.startTime).toBe(new Date(start).toISOString());
    expect(w.totals?.timerS).toBe(1800);
    expect(w.totals?.distanceM).toBeCloseTo(5401, 0);
    expect(w.totals?.calories).toBe(350);
    expect(w.totals?.ascentM).toBeCloseTo(12, 1);
    expect(w.streams.t).toHaveLength(1801);
    expect(w.streams.hr![100]).toBe(150);
    expect(w.streams.cad![200]).toBe(85); // 170 spm → 85 strides/min
    const { summary } = summarize(w);
    expect(summary.distanceM).toBeCloseTo(5401, -1);
    expect(summary.movingS).toBeGreaterThan(1790);
    expect(summary.bestEfforts.find((e) => e.key === "5k")).toBeTruthy();
    expect(summary.avgHr).toBe(150);
  });

  it("treats indoor runs as treadmill and builds distance from the distance series", () => {
    const indoor = {
      data: {
        workouts: [
          {
            name: "Indoor Run",
            start: pst(start),
            end: pst(start + 600 * 1000),
            duration: 600,
            isIndoor: true,
            distance: { qty: 2, units: "km" },
            heartRateData: Array.from({ length: 11 }, (_, i) => ({ date: pst(start + i * 60000), Avg: 140, Min: 139, Max: 141 })),
            walkingAndRunningDistance: Array.from({ length: 10 }, (_, i) => ({ date: pst(start + i * 60000), qty: 0.2, units: "km" })),
          },
        ],
      },
    };
    const w = parseHealthAutoExport(indoor).workouts[0];
    expect(w.sport).toBe("treadmill");
    expect(w.streams.dist![w.streams.dist!.length - 1]).toBeCloseTo(2000, 0);
    const { summary } = summarize(w);
    expect(summary.distanceM).toBeCloseTo(2000, 0);
  });
});

describe("Health Auto Export – workouts v1", () => {
  it("parses legacy heart rate and route fields", () => {
    const start = Date.UTC(2026, 1, 6, 15, 0, 0);
    const r = parseHealthAutoExport({
      data: {
        workouts: [
          {
            name: "Cycling",
            start: pst(start),
            end: pst(start + 1200 * 1000),
            activeEnergy: { qty: 1000, units: "kJ" },
            distance: { qty: 8, units: "km" },
            heartRateData: Array.from({ length: 21 }, (_, i) => ({ date: pst(start + i * 60000), qty: 130, units: "bpm" })),
            route: Array.from({ length: 1201 }, (_, i) => ({ lat: 45 + (i * 6.67) / 111195, lon: 7, altitude: 100, timestamp: pst(start + i * 1000) })),
          },
        ],
      },
    });
    const w = r.workouts[0];
    expect(w.sport).toBe("ride");
    expect(w.totals?.calories).toBeCloseTo(239, 0);
    expect(w.streams.lat).toHaveLength(1201);
    expect(w.streams.hr![600]).toBe(130);
  });
});

describe("Health Auto Export – metrics", () => {
  it("maps weight, resting HR, HRV, VO2max, body fat, sleep and nutrition", () => {
    const r = parseHealthAutoExport({
      data: {
        metrics: [
          { name: "weight_body_mass", units: "lb", data: [{ qty: 176.37, date: "2026-02-06 07:00:00 -0800", source: "Scale" }] },
          { name: "resting_heart_rate", units: "count/min", data: [{ qty: 52, date: "2026-02-06 00:00:00 -0800" }] },
          { name: "heart_rate_variability", units: "ms", data: [{ qty: 40, date: "2026-02-06 03:00:00 -0800" }, { qty: 60, date: "2026-02-06 04:00:00 -0800" }] },
          { name: "vo2_max", units: "ml/(kg·min)", data: [{ qty: 48.3, date: "2026-02-06 09:00:00 -0800" }] },
          { name: "body_fat_percentage", units: "%", data: [{ qty: 18.2, date: "2026-02-06 07:00:00 -0800" }] },
          {
            name: "sleep_analysis",
            units: "hr",
            data: [{ date: "2026-02-06 00:00:00 -0800", totalSleep: 7.5, asleep: 0.5, core: 3.5, deep: 1.5, rem: 2, inBed: 8, awake: 0 }],
          },
          {
            name: "dietary_energy",
            units: "kcal",
            data: [
              { qty: 1200, date: "2026-02-06 08:00:00 -0800", source: "Lose It!" },
              { qty: 900, date: "2026-02-06 13:00:00 -0800", source: "Lose It!" },
            ],
          },
          { name: "heart_rate", units: "count/min", data: [{ date: "2026-02-06 14:30:00 -0800", Min: 65, Avg: 72, Max: 85 }] },
          { name: "height", units: "cm", data: [{ qty: 180, date: "2026-02-06 07:00:00 -0800" }] },
        ],
      },
    });
    const d = r.daily.find((x) => x.date === "2026-02-06")!;
    expect(d.weightKg).toBeCloseTo(80, 1);
    expect(d.restingHr).toBe(52);
    expect(d.hrvMs).toBe(50);
    expect(d.vo2maxReported).toBe(48.3);
    expect(d.bodyFatPct).toBe(18.2);
    expect(d.sleepHours).toBe(7.5);
    expect(d.caloriesIn).toBe(2100);
    expect(r.profile.heightCm).toBe(180);
    expect(r.ignoredMetrics).toContain("heart_rate");
  });

  it("unions unsummarized sleep segments and ignores in-bed / awake", () => {
    const r = parseHealthAutoExport({
      data: {
        metrics: [
          {
            name: "sleep_analysis",
            units: "hr",
            data: [
              { startDate: "2026-02-05 23:00:00 -0800", endDate: "2026-02-06 03:00:00 -0800", qty: 4, value: "Core", source: "Watch" },
              { startDate: "2026-02-06 02:00:00 -0800", endDate: "2026-02-06 06:30:00 -0800", qty: 4.5, value: "Asleep", source: "Phone" },
              { startDate: "2026-02-05 22:30:00 -0800", endDate: "2026-02-06 06:45:00 -0800", qty: 8.25, value: "In Bed", source: "Watch" },
              { startDate: "2026-02-06 06:30:00 -0800", endDate: "2026-02-06 06:40:00 -0800", qty: 0.17, value: "Awake", source: "Watch" },
            ],
          },
        ],
      },
    });
    expect(r.daily.find((x) => x.date === "2026-02-06")!.sleepHours).toBe(7.5);
  });

  it("tolerates malformed input", () => {
    expect(parseHealthAutoExport(null).workouts).toEqual([]);
    expect(parseHealthAutoExport({ data: { workouts: [{ name: "Run" }] } }).warnings.length).toBe(1);
  });
});
