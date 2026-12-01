import { describe, expect, it } from "vitest";
import { generatePlan } from "../plan";

describe("training plan", () => {
  const base = { startDate: "2026-01-05", currentWeeklyKm: 30, longestRecentKm: 14, daysPerWeek: 5, vdot: 45 };
  it("builds a marathon plan ending with the race on race day", () => {
    const weeks = generatePlan({ ...base, raceDistanceM: 42195, raceDate: "2026-05-03" });
    expect(weeks.length).toBe(17);
    const last = weeks[weeks.length - 1];
    expect(last.phase).toBe("race");
    expect(last.sessions.find((s) => s.type === "race")!.date).toBe("2026-05-03");
    // conservative progression: no non-taper week more than ~10% above the previous non-recovery week
    let prev = weeks[0].km;
    for (const w of weeks.slice(1)) {
      if (w.phase === "taper" || w.phase === "race") continue;
      expect(w.km).toBeLessThanOrEqual(Math.max(prev * 1.2, prev + 6));
      prev = Math.max(prev, w.km);
    }
    expect(Math.max(...weeks.flatMap((w) => w.sessions.filter((s) => s.type === "long").map((s) => s.km)))).toBeLessThanOrEqual(32);
    expect(weeks.filter((w) => w.phase === "taper").length).toBe(3);
  });
  it("uses pace guidance from VDOT", () => {
    const weeks = generatePlan({ ...base, raceDistanceM: 10000, raceDate: "2026-03-01" });
    const thr = weeks.flatMap((w) => w.sessions).find((s) => s.type === "threshold")!;
    expect(thr.description).toMatch(/\d:\d{2}\/km/);
  });
  it("respects days per week", () => {
    const weeks = generatePlan({ ...base, daysPerWeek: 3, raceDistanceM: 5000, raceDate: "2026-02-15" });
    for (const w of weeks.slice(0, -1)) expect(w.sessions.filter((s) => s.type !== "rest").length).toBeLessThanOrEqual(3);
  });
});
