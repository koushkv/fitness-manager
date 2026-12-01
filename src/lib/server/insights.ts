import "server-only";
import type { Activity } from "@/lib/db/schema";
import { type Sport, sportFamily, sportLabel, usesPace } from "@/lib/analysis/sports";
import { timeInZones } from "@/lib/analysis/hr";
import { bestEffortLabel } from "@/lib/analysis/summarize";
import { median } from "@/lib/analysis/stats";
import { formatDistance, formatDuration, formatPace, formatSpeed } from "@/lib/format";
import type { AthleteContext } from "./athlete";
import type { MatchedActivity } from "./queries";
import { loadFor } from "./derived";

export interface Insight {
  tone: "positive" | "neutral" | "caution";
  title: string;
  detail: string;
}

/**
 * Deterministic, data-backed observations about one activity. Every statement is
 * derived from the user's own recorded data; nothing is generated or guessed.
 */
export function activityInsights(opts: {
  activity: Activity;
  ctx: AthleteContext;
  efforts: { key: string; elapsedS: number; rank: number }[];
  matched: MatchedActivity[];
  recentSameFamily: Pick<Activity, "id" | "sport" | "movingS" | "distanceM" | "hrHistogram" | "normalizedPower" | "ngpSpeed" | "rpe" | "deviceCalories" | "avgPower" | "gapSpeed" | "avgSpeed" | "elapsedS">[];
  segmentPRs: { name: string; rank: number; elapsedS: number }[];
}): Insight[] {
  const { activity: a, ctx, efforts, matched, recentSameFamily, segmentPRs } = opts;
  const out: Insight[] = [];
  const sport = (a.sport as Sport) ?? "other";
  const pace = usesPace(sport);
  const units = ctx.units;

  const prs = efforts.filter((e) => e.rank === 1);
  if (prs.length) {
    out.push({
      tone: "positive",
      title: prs.length === 1 ? `Personal record: ${bestEffortLabel(prs[0].key)}` : `${prs.length} personal records`,
      detail: prs.map((p) => `${bestEffortLabel(p.key)} in ${formatDuration(p.elapsedS)}`).join(" · "),
    });
  }
  const podium = efforts.filter((e) => e.rank === 2 || e.rank === 3);
  if (podium.length) {
    out.push({
      tone: "positive",
      title: "Near your best",
      detail: podium
        .map((p) => `${p.rank === 2 ? "2nd" : "3rd"} fastest ${bestEffortLabel(p.key)} ever (${formatDuration(p.elapsedS)})`)
        .join(" · "),
    });
  }
  const segPr = segmentPRs.filter((s) => s.rank === 1);
  if (segPr.length) {
    out.push({
      tone: "positive",
      title: `Segment PR${segPr.length > 1 ? "s" : ""}`,
      detail: segPr.map((s) => `${s.name} in ${formatDuration(s.elapsedS)}`).join(" · "),
    });
  }

  // matched route comparison
  if (matched.length >= 1 && a.movingS > 0) {
    const all = [...matched.map((m) => m.movingS), a.movingS].sort((x, y) => x - y);
    const position = all.indexOf(a.movingS) + 1;
    const avg = matched.reduce((s, m) => s + m.movingS, 0) / matched.length;
    const diff = a.movingS - avg;
    let detail = `You have done this route ${matched.length + 1} times. This was #${position} by moving time, ${
      Math.abs(diff) < 1 ? "level with" : `${formatDuration(Math.abs(diff))} ${diff < 0 ? "faster" : "slower"} than`
    } your average there.`;
    const withHr = matched.filter((m) => m.avgHr && m.avgSpeed);
    if (a.avgHr && a.avgSpeed && withHr.length >= 2) {
      const efPast = median(withHr.map((m) => m.avgSpeed! / m.avgHr!))!;
      const efNow = a.avgSpeed / a.avgHr;
      const pct = ((efNow - efPast) / efPast) * 100;
      if (Math.abs(pct) >= 2)
        detail += ` Speed per heartbeat was ${Math.abs(pct).toFixed(1)}% ${pct > 0 ? "better" : "worse"} than your median on this route.`;
    }
    out.push({ tone: diff <= 0 ? "positive" : "neutral", title: "Matched route", detail });
  }

  // load relative to typical
  const load = loadFor(a, ctx);
  const recentLoads = recentSameFamily
    .filter((r) => r.id !== a.id)
    .map((r) => loadFor(r, ctx)?.load)
    .filter((x): x is number => typeof x === "number");
  if (load && recentLoads.length >= 5) {
    const med = median(recentLoads)!;
    if (med > 0) {
      const ratio = load.load / med;
      if (ratio >= 1.5 || ratio <= 0.6) {
        out.push({
          tone: ratio >= 1.5 ? "caution" : "neutral",
          title: ratio >= 1.5 ? "Big training day" : "Light session",
          detail: `Training load ${Math.round(load.load)} is ${ratio.toFixed(1)}× your median ${sportFamily(sport) === "run" ? "run" : sportLabel(sport).toLowerCase()} over the last 90 days (${Math.round(med)}).${ratio >= 1.5 ? " Plan recovery accordingly." : ""}`,
        });
      }
    }
  }

  // longest in 90 days
  if (a.distanceM > 0 && recentSameFamily.length >= 3) {
    const longer = recentSameFamily.filter((r) => r.id !== a.id && r.distanceM > a.distanceM).length;
    if (longer === 0)
      out.push({
        tone: "positive",
        title: "Longest in 90 days",
        detail: `${formatDistance(a.distanceM, units)} is your longest ${sportLabel(sport).toLowerCase()} in the last 90 days.`,
      });
  }

  // aerobic decoupling
  if (a.decouplingPct !== null && a.movingS >= 2400) {
    const d = a.decouplingPct;
    if (d < 5)
      out.push({
        tone: "positive",
        title: "Aerobically coupled",
        detail: `Heart rate drifted only ${d.toFixed(1)}% relative to ${pace ? "grade-adjusted pace" : "power"} between the first and second half (under 5% is the usual marker of good aerobic endurance at this intensity).`,
      });
    else
      out.push({
        tone: "caution",
        title: "Cardiac drift",
        detail: `Output per heartbeat fell ${d.toFixed(1)}% from the first to the second half. Above ~5% commonly points to the duration or intensity exceeding current aerobic endurance, or to heat/dehydration.`,
      });
  }

  // zone distribution
  if (a.hrHistogram?.length && ctx.hrZones) {
    const z = timeInZones(a.hrHistogram, ctx.hrZones);
    const total = z.reduce((s, x) => s + x, 0);
    if (total > 300) {
      const maxIdx = z.indexOf(Math.max(...z));
      const share = (z[maxIdx] / total) * 100;
      const hi = ((z[3] + z[4]) / total) * 100;
      out.push({
        tone: "neutral",
        title: "Intensity",
        detail: `${share.toFixed(0)}% of heart-rate time in Zone ${maxIdx + 1} (${ctx.hrZones[maxIdx].name}); ${hi.toFixed(0)}% in Zones 4–5.`,
      });
    }
  }

  // hills
  if (pace && a.gapSpeed && a.avgSpeed && a.distanceM > 1000) {
    const pct = ((a.gapSpeed - a.avgSpeed) / a.avgSpeed) * 100;
    if (pct >= 3)
      out.push({
        tone: "neutral",
        title: "Hilly effort",
        detail: `Terrain made this ${pct.toFixed(0)}% harder than flat ground: grade-adjusted pace ${formatPace(a.gapSpeed, units)} vs ${formatPace(a.avgSpeed, units)} actual.`,
      });
  } else if (!pace && a.avgSpeed && a.elevationGainM && a.distanceM > 0) {
    const mPerKm = (a.elevationGainM / a.distanceM) * 1000;
    if (mPerKm > 15)
      out.push({
        tone: "neutral",
        title: "Climbing",
        detail: `${mPerKm.toFixed(0)} m of climbing per km at ${formatSpeed(a.avgSpeed, units)} average.`,
      });
  }
  return out;
}
