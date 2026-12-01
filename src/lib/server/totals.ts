import "server-only";
import { addDays, localDateKey, weekStart } from "@/lib/format";
import { sportsInGroup, type Sport } from "@/lib/analysis/sports";
import type { Goal } from "@/lib/db/schema";
import type { AthleteContext } from "./athlete";
import type { LightActivity } from "./queries";

export interface Totals {
  count: number;
  distanceM: number;
  movingS: number;
  elevationM: number;
}

export function emptyTotals(): Totals {
  return { count: 0, distanceM: 0, movingS: 0, elevationM: 0 };
}

export function addTo(t: Totals, a: Pick<LightActivity, "distanceM" | "movingS" | "elevationGainM">) {
  t.count++;
  t.distanceM += a.distanceM || 0;
  t.movingS += a.movingS || 0;
  t.elevationM += a.elevationGainM || 0;
}

export function inGroup(sport: string, group: string): boolean {
  const s = sportsInGroup(group);
  return !s || s.includes(sport as Sport);
}

/** Start/end (YYYY-MM-DD, end exclusive) of the period containing `today`. */
export function periodRange(period: string, today: string, weekStartsOn: number): [string, string] {
  if (period === "week") {
    const s = weekStart(today, weekStartsOn);
    return [s, addDays(s, 7)];
  }
  if (period === "month") {
    const s = `${today.slice(0, 7)}-01`;
    const d = new Date(`${s}T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + 1);
    return [s, d.toISOString().slice(0, 10)];
  }
  const y = today.slice(0, 4);
  return [`${y}-01-01`, `${Number(y) + 1}-01-01`];
}

export function goalValue(metric: string, t: Totals): number {
  switch (metric) {
    case "distance":
      return t.distanceM;
    case "time":
      return t.movingS;
    case "elevation":
      return t.elevationM;
    default:
      return t.count;
  }
}

export interface GoalProgress {
  goal: Goal;
  value: number;
  start: string;
  end: string;
  /** fraction of the period elapsed (0..1) */
  elapsedFraction: number;
  /** projected end-of-period value at the current rate */
  projected: number;
}

export function goalProgress(goals: Goal[], acts: LightActivity[], ctx: AthleteContext): GoalProgress[] {
  const today = localDateKey(new Date(), ctx.tz);
  return goals.map((g) => {
    const [start, end] = periodRange(g.period, today, ctx.weekStartsOn);
    const t = emptyTotals();
    for (const a of acts) {
      const d = localDateKey(a.startTime, ctx.tz);
      if (d >= start && d < end && inGroup(a.sport, g.sportGroup)) addTo(t, a);
    }
    const value = goalValue(g.metric, t);
    const totalDays = (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000;
    const elapsedDays = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000 + 1;
    const elapsedFraction = Math.min(1, Math.max(0, elapsedDays / totalDays));
    return { goal: g, value, start, end, elapsedFraction, projected: elapsedFraction > 0 ? value / elapsedFraction : value };
  });
}
