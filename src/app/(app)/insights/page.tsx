import Link from "next/link";
import type { Metadata } from "next";
import { and, asc, eq, gte, inArray, isNotNull } from "drizzle-orm";
import { Trash2 } from "lucide-react";
import { db } from "@/lib/db";
import { activities, bestEfforts, bodyMetrics, strengthSets, targets } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/dal";
import { deleteTarget } from "@/lib/actions/goals";
import { getAthleteContext } from "@/lib/server/athlete";
import { getFitnessTimeline } from "@/lib/server/queries";
import { caloriesFor } from "@/lib/server/derived";
import { getVo2Summary, RACE_DISTANCES } from "@/lib/server/performance";
import { predictRaceTime, riegel, trainingPaces, vdot } from "@/lib/analysis/vo2";
import { projectTrend, trendWeights, KCAL_PER_KG, type TrendProjection } from "@/lib/analysis/projection";
import { dailyLoadForTargetCtl, projectFitness } from "@/lib/analysis/load";
import { trainingStatus } from "@/lib/analysis/status";
import { estimate1RM } from "@/lib/analysis/strength";
import { mifflinStJeor } from "@/lib/analysis/calories";
import { SPORT_GROUPS } from "@/lib/analysis/sports";
import { bestEffortLabel } from "@/lib/analysis/summarize";
import { linearRegression } from "@/lib/analysis/stats";
import {
  addDays,
  daysBetween,
  formatDate,
  formatDuration,
  formatNumber,
  formatPace,
  formatWeight,
  localDateKey,
  weightValue,
  weightUnit,
} from "@/lib/format";
import { Badge, Card, CardBody, CardHeader, Note, PageHeader, Stat } from "@/components/ui";
import { TimeSeriesChart } from "@/components/charts/Charts";
import { TargetForm } from "./TargetForm";

export const metadata: Metadata = { title: "Predictions & Targets" };

const DAY = 86400000;

function Projection({
  p,
  fmt,
  unit,
  higherIsBetter = true,
  target,
  targetDate,
  tz,
}: {
  p: TrendProjection | null;
  fmt: (v: number) => string;
  unit: string;
  higherIsBetter?: boolean;
  target?: number | null;
  targetDate?: string | null;
  tz: string;
}) {
  if (!p) return <p className="text-xs text-muted">Not enough data points for a trend yet (needs ≥4 measurements spread over ≥2 weeks).</p>;
  const improving = higherIsBetter ? p.slopePerWeek > 0 : p.slopePerWeek < 0;
  return (
    <div className="space-y-2 text-sm">
      <p>
        Trend: <b className={p.significant ? (improving ? "text-brand-700" : "text-amber-700") : ""}>{p.slopePerWeek >= 0 ? "+" : ""}{fmt(p.slopePerWeek)} {unit}/week</b>{" "}
        <span className="text-xs text-muted">
          ({p.n} points, R² {p.r2.toFixed(2)}{p.significant ? "" : ", not statistically distinguishable from flat"})
        </span>
      </p>
      <div className="grid grid-cols-3 gap-2">
        {p.horizon.map((h) => (
          <div key={h.weeks} className="rounded-md bg-canvas px-2 py-1.5">
            <div className="text-[11px] text-muted">In {h.weeks} weeks</div>
            <div className="tabular font-semibold">{fmt(h.value)}</div>
            <div className="tabular text-[10px] text-faint">
              95%: {fmt(h.low)}–{fmt(h.high)}
            </div>
          </div>
        ))}
      </div>
      {target !== undefined && target !== null ? (
        <p className="text-xs">
          {(higherIsBetter ? p.current >= target : p.current <= target) ? (
            <span className="text-brand-700">
              Your current trend value ({fmt(p.current)} {unit}) has already reached the target of {fmt(target)} {unit}.
            </span>
          ) : p.targetReachable && p.targetDate ? (
            <>
              At the current rate you reach <b>{fmt(target)} {unit}</b> around <b>{formatDate(new Date(p.targetDate), tz, "short")}</b>
              {targetDate ? (p.targetDate <= Date.parse(`${targetDate}T23:59:59Z`) ? " — ahead of your target date." : ` — after your target date (${formatDate(`${targetDate}T12:00:00Z`, "UTC", "short")}).`) : "."}
            </>
          ) : (
            <span className="text-amber-700">
              The current trend does not lead to {fmt(target)} {unit}
              {p.significant ? "" : " (no clear trend yet)"}.
            </span>
          )}
          {targetDate && daysBetween(new Date().toISOString().slice(0, 10), targetDate) > 0 ? (
            <span className="text-muted">
              {" "}
              Required rate: {fmt(((target - p.current) / daysBetween(new Date().toISOString().slice(0, 10), targetDate)) * 7)} {unit}/week.
            </span>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}

export default async function InsightsPage() {
  const user = await requireUser();
  const ctx = await getAthleteContext(user.id);
  const units = ctx.units;
  const today = localDateKey(new Date(), ctx.tz);
  const now = Date.now();
  const runSports = SPORT_GROUPS.find((g) => g.key === "run")!.sports;
  const rideSports = SPORT_GROUPS.find((g) => g.key === "ride")!.sports;

  const [vo2, timeline, targetRows, efforts, runs, rides, sets, weights, recentActs] = await Promise.all([
    getVo2Summary(ctx),
    getFitnessTimeline(ctx),
    db.select().from(targets).where(eq(targets.userId, user.id)),
    db
      .select({ key: bestEfforts.effortKey, distanceM: bestEfforts.distanceM, elapsedS: bestEfforts.elapsedS, achievedAt: bestEfforts.achievedAt, activityId: bestEfforts.activityId })
      .from(bestEfforts)
      .where(and(eq(bestEfforts.userId, user.id), gte(bestEfforts.distanceM, 1500), gte(bestEfforts.achievedAt, new Date(now - 730 * DAY)))),
    db
      .select({ startTime: activities.startTime, ef: activities.efficiencyFactor, dec: activities.decouplingPct, movingS: activities.movingS, distanceM: activities.distanceM })
      .from(activities)
      .where(and(eq(activities.userId, user.id), inArray(activities.sport, runSports), gte(activities.startTime, new Date(now - 365 * DAY))))
      .orderBy(asc(activities.startTime)),
    db
      .select({ startTime: activities.startTime, ef: activities.efficiencyFactor, dec: activities.decouplingPct, movingS: activities.movingS })
      .from(activities)
      .where(and(eq(activities.userId, user.id), inArray(activities.sport, rideSports), gte(activities.startTime, new Date(now - 365 * DAY)), isNotNull(activities.efficiencyFactor)))
      .orderBy(asc(activities.startTime)),
    db
      .select({ exercise: strengthSets.exercise, reps: strengthSets.reps, weightKg: strengthSets.weightKg, warm: strengthSets.isWarmup, activityId: strengthSets.activityId, at: strengthSets.performedAt })
      .from(strengthSets)
      .where(and(eq(strengthSets.userId, user.id), gte(strengthSets.performedAt, new Date(now - 730 * DAY)))),
    db
      .select({ date: bodyMetrics.date, weightKg: bodyMetrics.weightKg, caloriesIn: bodyMetrics.caloriesIn })
      .from(bodyMetrics)
      .where(and(eq(bodyMetrics.userId, user.id), gte(bodyMetrics.date, addDays(today, -365))))
      .orderBy(asc(bodyMetrics.date)),
    db
      .select({
        sport: activities.sport,
        movingS: activities.movingS,
        elapsedS: activities.elapsedS,
        hrHistogram: activities.hrHistogram,
        normalizedPower: activities.normalizedPower,
        ngpSpeed: activities.ngpSpeed,
        rpe: activities.rpe,
        deviceCalories: activities.deviceCalories,
        avgPower: activities.avgPower,
        gapSpeed: activities.gapSpeed,
        avgSpeed: activities.avgSpeed,
      })
      .from(activities)
      .where(and(eq(activities.userId, user.id), gte(activities.startTime, new Date(now - 28 * DAY)))),
  ]);
  const target = (kind: string) => targetRows.find((t) => t.kind === kind) ?? null;

  // ---------- VO2max --------------------------------------------------------
  const vo2Target = target("vo2max");
  const vo2Series = vo2.hrMethod.length >= 4 ? vo2.hrMethod : vo2.device;
  const vo2Source = vo2.hrMethod.length >= 4 ? "HR–pace estimates" : "Apple Watch estimates";
  const vo2Proj = projectTrend(
    vo2Series.filter((p) => p.t >= now - 180 * DAY).map((p) => ({ t: p.t, v: p.value })),
    { target: vo2Target?.targetValue ?? null },
  );
  // VDOT by month
  const vdotByMonth = new Map<string, { t: number; v: number }>();
  for (const e of efforts) {
    if (e.key.startsWith("ride_")) continue;
    const v = vdot(e.distanceM, e.elapsedS);
    if (!v) continue;
    const m = e.achievedAt.toISOString().slice(0, 7);
    const cur = vdotByMonth.get(m);
    if (!cur || v > cur.v) vdotByMonth.set(m, { t: e.achievedAt.getTime(), v });
  }
  const vdotPts = [...vdotByMonth.values()].sort((a, b) => a.t - b.t);
  const vo2Chart = [
    ...vo2.hrMethod.map((p) => ({ x: p.t, hr: Math.round(p.value * 10) / 10, dev: null, vd: null })),
    ...vo2.device.map((p) => ({ x: p.t, hr: null, dev: p.value, vd: null })),
    ...vdotPts.map((p) => ({ x: p.t, hr: null, dev: null, vd: Math.round(p.v * 10) / 10 })),
  ].sort((a, b) => a.x - b.x);

  // ---------- race --------------------------------------------------------
  const raceTargets = targetRows.filter((t) => t.kind === "race");
  const sourceEffort = ctx.currentVdot ? efforts.find((e) => e.activityId === ctx.currentVdot!.activityId && e.key === ctx.currentVdot!.effortKey) : null;
  const vdotProj = projectTrend(vdotPts.filter((p) => p.t >= now - 365 * DAY).map((p) => ({ t: p.t, v: p.v })), { minPoints: 3, minSpanDays: 30 });
  const paces = ctx.currentVdot ? trainingPaces(ctx.currentVdot.value) : null;

  // ---------- stamina -------------------------------------------------------
  const status = timeline ? trainingStatus(timeline.series) : null;
  const fitTarget = target("fitness");
  const last = timeline?.series[timeline.series.length - 1] ?? null;
  const proj6 = last && status ? projectFitness(last, 42, status.chronicWeekly / 7, new Date(`${today}T00:00:00Z`)) : null;
  const efRuns = runs.filter((r) => r.ef && r.movingS >= 1200);
  const efProj = projectTrend(efRuns.filter((r) => r.startTime.getTime() >= now - 120 * DAY).map((r) => ({ t: r.startTime.getTime(), v: r.ef! })));
  const longRuns = runs.filter((r) => r.dec !== null && r.movingS >= 3600);
  const efRides = rides.filter((r) => r.ef && r.movingS >= 1800);
  const efRideProj = projectTrend(efRides.filter((r) => r.startTime.getTime() >= now - 120 * DAY).map((r) => ({ t: r.startTime.getTime(), v: r.ef! })));

  // ---------- strength ------------------------------------------------------
  const perSession = new Map<string, Map<string, { t: number; v: number }>>();
  for (const s of sets) {
    if (s.warm || s.weightKg <= 0 || s.reps > 12) continue;
    const e = estimate1RM(s.weightKg, s.reps);
    if (!e) continue;
    const ex = s.exercise;
    const m = perSession.get(ex) ?? new Map();
    const cur = m.get(s.activityId);
    if (!cur || e.value > cur.v) m.set(s.activityId, { t: s.at.getTime(), v: e.value });
    perSession.set(ex, m);
  }
  const lifts = [...perSession.entries()]
    .map(([exercise, m]) => ({ exercise, pts: [...m.values()].sort((a, b) => a.t - b.t) }))
    .sort((a, b) => b.pts.length - a.pts.length)
    .slice(0, 6);
  const strengthTargets = targetRows.filter((t) => t.kind === "strength");

  // ---------- weight & energy -------------------------------------------------
  const wEntries = weights.filter((w) => w.weightKg).map((w) => ({ date: w.date, weight: w.weightKg! }));
  const trend = trendWeights(wEntries);
  const weightTarget = target("weight");
  const wProj = projectTrend(
    trend.filter((x) => x.date >= addDays(today, -42)).map((x) => ({ t: Date.parse(`${x.date}T12:00:00Z`), v: x.trend })),
    { target: weightTarget?.targetValue ?? null, minPoints: 5 },
  );
  const bmr = ctx.weight && ctx.heightCm && ctx.age && ctx.sex ? mifflinStJeor(ctx.weight.value, ctx.heightCm, ctx.age, ctx.sex) : null;
  const exerciseKcal = recentActs.reduce((a, r) => a + (caloriesFor(r, ctx)?.kcal ?? 0), 0) / 28;
  const tdeeEstimate = bmr ? bmr * 1.2 + exerciseKcal : null;
  // adaptive: intake vs trend change over the last 28 days
  const intake = weights.filter((w) => w.caloriesIn && w.date >= addDays(today, -28));
  let adaptiveTdee: number | null = null;
  const t28 = trend.filter((x) => x.date >= addDays(today, -28));
  if (intake.length >= 14 && t28.length >= 2) {
    const reg = linearRegression(
      t28.map((x) => Date.parse(`${x.date}T00:00:00Z`) / DAY),
      t28.map((x) => x.trend),
    );
    if (reg) {
      const avgIn = intake.reduce((a, w) => a + w.caloriesIn!, 0) / intake.length;
      adaptiveTdee = avgIn - reg.slope * KCAL_PER_KG;
    }
  }
  const latestTrend = trend.length ? trend[trend.length - 1].trend : null;

  const wFmt = (v: number) => weightValue(v, units).toFixed(1);
  const exercises = [...new Set(sets.map((s) => s.exercise))];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Predictions & Targets"
        subtitle="Projections fitted to your own measurements with confidence intervals. Where data is thin, we say so instead of guessing."
        actions={
          <Link href="/plan" className="text-sm font-medium text-brand-700 hover:underline">
            Training plan →
          </Link>
        }
      />

      <Card>
        <CardHeader title="Your targets" subtitle="Set what you are working towards; each section below tracks it" />
        <CardBody className="space-y-4">
          {targetRows.length ? (
            <div className="flex flex-wrap gap-2">
              {targetRows.map((t) => (
                <div key={t.id} className="flex items-center gap-2 rounded-full border border-line bg-canvas py-1 pl-3 pr-1 text-sm">
                  <span>
                    {t.kind === "vo2max"
                      ? `VO2max ${t.targetValue}`
                      : t.kind === "race"
                        ? `${RACE_DISTANCES.find((r) => Math.abs(r.m - (t.distanceM ?? 0)) < 1)?.label ?? `${((t.distanceM ?? 0) / 1000).toFixed(1)} km`} in ${formatDuration(t.targetValue)}`
                        : t.kind === "weight"
                          ? `Weight ${formatWeight(t.targetValue, units)}`
                          : t.kind === "strength"
                            ? `${t.exercise} ${formatWeight(t.targetValue, units, 0)}`
                            : `Fitness ${t.targetValue}`}
                    {t.targetDate ? <span className="text-muted"> · by {formatDate(`${t.targetDate}T12:00:00Z`, "UTC", "short")}</span> : null}
                  </span>
                  <form action={deleteTarget}>
                    <input type="hidden" name="id" value={t.id} />
                    <button className="rounded-full p-1 text-faint hover:bg-white hover:text-red-600" aria-label="Remove target">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </form>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted">No targets yet.</p>
          )}
          <TargetForm units={units} exercises={exercises} />
        </CardBody>
      </Card>

      {/* VO2max */}
      <Card>
        <CardHeader title="VO2max" subtitle="Maximal oxygen uptake (ml/kg/min) — several independent estimates, each labelled with its method" />
        <CardBody className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat
              label="HR–pace estimate"
              value={vo2.hrCurrent ? vo2.hrCurrent.value.toFixed(1) : "–"}
              sub={vo2.hrCurrent ? `median of ${vo2.hrCurrent.runs} runs, last 6 weeks` : !ctx.restingHr || !ctx.maxHr ? "set max & resting HR" : "needs ≥2 steady runs with HR in 6 weeks"}
            />
            <Stat
              label="Apple Watch"
              value={vo2.deviceLatest ? vo2.deviceLatest.value.toFixed(1) : "–"}
              sub={vo2.deviceLatest ? `latest, ${formatDate(new Date(vo2.deviceLatest.t), "UTC", "short")}` : "import Apple Health to compare"}
            />
            <Stat
              label="VDOT (race performance)"
              value={ctx.currentVdot ? ctx.currentVdot.value.toFixed(1) : "–"}
              sub={ctx.currentVdot ? `${bestEffortLabel(ctx.currentVdot.effortKey)} effort, ${formatDate(ctx.currentVdot.achievedAt, ctx.tz, "short")}` : "needs a hard effort ≥1.5 km"}
            />
            <Stat label="Resting-HR ratio (Uth 2004)" value={vo2.uth ? vo2.uth.toFixed(1) : "–"} sub="population formula 15.3 × HRmax/HRrest — rough" />
          </div>
          {vo2Chart.length ? (
            <TimeSeriesChart
              height={240}
              data={vo2Chart}
              series={[
                { key: "hr", label: "HR–pace estimate", color: "#0a8575", type: "scatter" },
                { key: "dev", label: "Apple Watch", color: "#2f6fe4", type: "scatter" },
                { key: "vd", label: "Monthly best VDOT", color: "#d99a1c", type: "scatter" },
              ]}
              refLines={vo2Target ? [{ y: vo2Target.targetValue, label: `Target ${vo2Target.targetValue}`, color: "#0a8575" }] : []}
            />
          ) : null}
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Projection ({vo2Source}, last 6 months)</p>
            <Projection p={vo2Proj} fmt={(v) => v.toFixed(1)} unit="" target={vo2Target?.targetValue} targetDate={vo2Target?.targetDate} tz={ctx.tz} />
          </div>
          <Note>
            HR–pace method: on steady, flat, 60-second windows the oxygen cost of your grade-adjusted speed (ACSM running equation) is divided by
            the fraction of heart-rate reserve used (Swain & Leutholtz 1997). Accuracy depends on correct max and resting heart rate. VDOT
            (Daniels) reflects race performance rather than lab VO2max and is the basis for race predictions. Typical training gains are a few
            percent over 8–12 weeks; projections assume your recent trend continues.
          </Note>
        </CardBody>
      </Card>

      {/* Race */}
      <Card>
        <CardHeader title="Race predictions" subtitle="Daniels VDOT from your best recent effort, with Riegel's formula as a cross-check" />
        <CardBody className="space-y-5">
          {ctx.currentVdot ? (
            <>
              <div className="overflow-x-auto">
                <table className="tabular w-full min-w-[520px] text-sm">
                  <thead className="text-left text-xs text-muted">
                    <tr className="border-b border-line">
                      <th className="py-1.5 font-medium">Distance</th>
                      <th className="py-1.5 font-medium">VDOT prediction</th>
                      <th className="py-1.5 font-medium">Pace</th>
                      <th className="py-1.5 font-medium">Riegel</th>
                      <th className="py-1.5 font-medium">Your target</th>
                    </tr>
                  </thead>
                  <tbody>
                    {RACE_DISTANCES.map((r) => {
                      const t = predictRaceTime(ctx.currentVdot!.value, r.m)!;
                      const rg = sourceEffort ? riegel(sourceEffort.elapsedS, sourceEffort.distanceM, r.m) : null;
                      const tgt = raceTargets.find((x) => Math.abs((x.distanceM ?? 0) - r.m) < 1);
                      const needed = tgt ? vdot(r.m, tgt.targetValue) : null;
                      return (
                        <tr key={r.key} className="border-b border-line/60">
                          <td className="py-1.5 font-medium">{r.label}</td>
                          <td className="py-1.5 font-semibold">{formatDuration(t)}</td>
                          <td className="py-1.5 text-muted">{formatPace(r.m / t, units)}</td>
                          <td className="py-1.5 text-muted">{rg ? formatDuration(rg) : "–"}</td>
                          <td className="py-1.5">
                            {tgt && needed ? (
                              <span>
                                {formatDuration(tgt.targetValue)}{" "}
                                {needed <= ctx.currentVdot!.value ? (
                                  <Badge tone="brand">within current fitness</Badge>
                                ) : (
                                  <Badge tone="warn">needs VDOT {needed.toFixed(1)} (+{(needed - ctx.currentVdot!.value).toFixed(1)})</Badge>
                                )}
                              </span>
                            ) : (
                              <span className="text-faint">–</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {raceTargets.map((t) => {
                const needed = vdot(t.distanceM!, t.targetValue);
                if (!needed || needed <= ctx.currentVdot!.value) return null;
                const gap = needed - ctx.currentVdot!.value;
                const weeksToRace = t.targetDate ? daysBetween(today, t.targetDate) / 7 : null;
                return (
                  <Note key={t.id} tone={weeksToRace !== null && gap / Math.max(weeksToRace, 0.1) > 0.25 ? "warn" : "info"}>
                    <b>{bestEffortLabel(RACE_DISTANCES.find((r) => Math.abs(r.m - t.distanceM!) < 1)?.key ?? "")} goal {formatDuration(t.targetValue)}</b>: you
                    need a VDOT of {needed.toFixed(1)}, {gap.toFixed(1)} above your current {ctx.currentVdot!.value.toFixed(1)}.
                    {weeksToRace !== null && weeksToRace > 0 ? ` That is ${(gap / weeksToRace).toFixed(2)} VDOT per week until race day.` : ""}
                    {vdotProj && vdotProj.significant && vdotProj.slopePerWeek > 0
                      ? ` Your monthly-best VDOT has been rising ${vdotProj.slopePerWeek.toFixed(2)} per week; at that rate you would get there in about ${Math.ceil(gap / vdotProj.slopePerWeek)} weeks.`
                      : " There isn't a clear upward VDOT trend in your data yet."}{" "}
                    Improvements of roughly 1 VDOT per month of consistent training are common for intermediate runners, less for experienced ones.
                  </Note>
                );
              })}
              {paces ? (
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Training paces (Daniels) for VDOT {ctx.currentVdot.value.toFixed(1)}</p>
                  <div className="grid gap-2 text-sm sm:grid-cols-5">
                    <Stat label="Easy / long" value={`${formatPace(paces.easy[1], units, false)}–${formatPace(paces.easy[0], units, false)}`} size="sm" />
                    <Stat label="Marathon" value={formatPace(paces.marathon, units)} size="sm" />
                    <Stat label="Threshold" value={formatPace(paces.threshold, units)} size="sm" />
                    <Stat label="Interval" value={formatPace(paces.interval, units)} size="sm" />
                    <Stat label="Repetition" value={formatPace(paces.repetition, units)} size="sm" />
                  </div>
                </div>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-muted">
              Race predictions need at least one hard running effort of 1.5 km or more in the last 120 days (a race, time trial or hard tempo).
              Mark races as “Race” when editing an activity.
            </p>
          )}
        </CardBody>
      </Card>

      {/* Stamina */}
      <Card>
        <CardHeader title="Stamina & aerobic endurance" subtitle="Chronic training load, aerobic efficiency and cardiac drift" />
        <CardBody className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Fitness (CTL) today" value={last ? formatNumber(last.ctl) : "–"} sub={status ? `${status.rampPerWeek >= 0 ? "+" : ""}${status.rampPerWeek.toFixed(1)} per week` : undefined} />
            <Stat label="In 6 weeks at current load" value={proj6 ? formatNumber(proj6[proj6.length - 1].ctl) : "–"} sub={status ? `avg ${formatNumber(status.chronicWeekly)} load/week` : undefined} />
            <Stat
              label="Running efficiency (EF)"
              value={efRuns.length ? efRuns[efRuns.length - 1].ef!.toFixed(2) : "–"}
              sub="normalized graded speed (m/min) per heartbeat"
            />
            <Stat
              label="Long-run decoupling"
              value={longRuns.length ? `${longRuns[longRuns.length - 1].dec!.toFixed(1)}%` : "–"}
              sub={longRuns.length ? "latest run ≥ 60 min; < 5% = aerobically fit" : "needs runs ≥ 60 min with HR"}
            />
          </div>
          {fitTarget && last ? (
            <Note>
              Fitness target {fitTarget.targetValue}
              {fitTarget.targetDate && fitTarget.targetDate > today
                ? `: requires an average of ${formatNumber(dailyLoadForTargetCtl(last.ctl, fitTarget.targetValue, daysBetween(today, fitTarget.targetDate)) * 7)} load per week until ${formatDate(`${fitTarget.targetDate}T12:00:00Z`, "UTC", "short")}.`
                : `: currently ${formatNumber(last.ctl)}.`}{" "}
              <Link href="/fitness" className="font-medium underline">
                Plan it on Fitness & Freshness
              </Link>
            </Note>
          ) : null}
          {efRuns.length >= 3 ? (
            <div>
              <TimeSeriesChart
                height={200}
                yFormat="dec2"
                data={efRuns.map((r) => ({ x: r.startTime.getTime(), ef: r.ef, dec: r.dec }))}
                series={[
                  { key: "ef", label: "Efficiency factor", color: "#0a8575" },
                  { key: "dec", label: "Decoupling %", color: "#d99a1c", yAxis: "right", type: "scatter" },
                ]}
                rightFormat="dec1"
              />
              <p className="mb-2 mt-3 text-xs font-semibold uppercase tracking-wide text-muted">Efficiency projection (runs, last 4 months)</p>
              <Projection p={efProj} fmt={(v) => v.toFixed(3)} unit="" tz={ctx.tz} />
            </div>
          ) : null}
          {efRides.length >= 3 ? (
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Cycling efficiency (NP ÷ HR) projection</p>
              <Projection p={efRideProj} fmt={(v) => v.toFixed(3)} unit="" tz={ctx.tz} />
            </div>
          ) : null}
        </CardBody>
      </Card>

      {/* Strength */}
      <Card>
        <CardHeader title="Strength" subtitle="Estimated one-rep max per session (best set ≤12 reps, Epley/Brzycki)" action={<Link href="/strength/new" className="text-xs font-medium text-brand-700">Log workout</Link>} />
        <CardBody>
          {lifts.length ? (
            <div className="grid gap-5 lg:grid-cols-2">
              {lifts.map((l) => {
                const tgt = strengthTargets.find((t) => t.exercise?.toLowerCase() === l.exercise.toLowerCase());
                const p = projectTrend(l.pts.filter((x) => x.t >= now - 180 * DAY).map((x) => ({ t: x.t, v: x.v })), { target: tgt?.targetValue ?? null, minPoints: 3 });
                const best = Math.max(...l.pts.map((x) => x.v));
                return (
                  <div key={l.exercise} className="rounded-lg border border-line p-3">
                    <div className="flex items-baseline justify-between">
                      <p className="font-semibold">{l.exercise}</p>
                      <p className="tabular text-sm">
                        best est. 1RM <b>{formatWeight(best, units)}</b>
                        {ctx.weight ? <span className="text-xs text-muted"> · {(best / ctx.weight.value).toFixed(2)}× BW</span> : null}
                      </p>
                    </div>
                    <TimeSeriesChart
                      height={140}
                      data={l.pts.map((x) => ({ x: x.t, v: Math.round(weightValue(x.v, units) * 10) / 10 }))}
                      series={[{ key: "v", label: "Est. 1RM", color: "#8a4fd8" }]}
                      yUnit={weightUnit(units)}
                      refLines={tgt ? [{ y: weightValue(tgt.targetValue, units), label: "target", color: "#8a4fd8" }] : []}
                    />
                    <Projection p={p} fmt={wFmt} unit={weightUnit(units)} target={tgt?.targetValue ?? null} targetDate={tgt?.targetDate} tz={ctx.tz} />
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-muted">
              Log strength workouts with sets, reps and weight to track estimated maxes.{" "}
              <Link href="/strength/new" className="font-medium text-brand-700">
                Log one now
              </Link>
              .
            </p>
          )}
        </CardBody>
      </Card>

      {/* Weight */}
      <Card>
        <CardHeader title="Body weight & energy" subtitle="Trend weight smooths day-to-day water fluctuations (exponential moving average, 10%)" action={<Link href="/body" className="text-xs font-medium text-brand-700">Log weight</Link>} />
        <CardBody className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Trend weight" value={latestTrend ? formatWeight(latestTrend, units) : "–"} sub={trend.length ? `${trend.length} weigh-ins in 12 months` : "no weigh-ins yet"} />
            <Stat
              label="Rate (6 weeks)"
              value={wProj ? `${wProj.slopePerWeek >= 0 ? "+" : ""}${wFmt(wProj.slopePerWeek)} ${weightUnit(units)}/wk` : "–"}
              sub={wProj && latestTrend ? `${((wProj.slopePerWeek / latestTrend) * 100).toFixed(2)}% of body weight per week` : undefined}
            />
            <Stat
              label="Resting metabolism (Mifflin-St Jeor)"
              value={bmr ? `${formatNumber(bmr)} kcal` : "–"}
              sub={bmr ? "per day" : "needs weight, height, age and sex"}
            />
            <Stat
              label="Est. daily expenditure"
              value={adaptiveTdee ? `${formatNumber(adaptiveTdee)} kcal` : tdeeEstimate ? `${formatNumber(tdeeEstimate)} kcal` : "–"}
              sub={adaptiveTdee ? "from your logged intake and weight trend" : tdeeEstimate ? `BMR × 1.2 + ${formatNumber(exerciseKcal)} kcal/day exercise (28-day avg)` : undefined}
            />
          </div>
          {trend.length >= 2 ? (
            <TimeSeriesChart
              height={220}
              data={trend.map((x) => ({ x: Date.parse(`${x.date}T12:00:00Z`), w: Math.round(weightValue(x.weight, units) * 10) / 10, tr: Math.round(weightValue(x.trend, units) * 10) / 10 }))}
              series={[
                { key: "w", label: "Weigh-in", color: "#9aa1ab", type: "scatter" },
                { key: "tr", label: "Trend", color: "#0a8575" },
              ]}
              yUnit={weightUnit(units)}
              refLines={weightTarget ? [{ y: weightValue(weightTarget.targetValue, units), label: "target", color: "#0a8575" }] : []}
            />
          ) : null}
          <Projection p={wProj} fmt={wFmt} unit={weightUnit(units)} higherIsBetter={weightTarget ? weightTarget.targetValue > (latestTrend ?? 0) : false} target={weightTarget?.targetValue ?? null} targetDate={weightTarget?.targetDate} tz={ctx.tz} />
          {weightTarget && latestTrend && weightTarget.targetDate && weightTarget.targetDate > today ? (
            (() => {
              const days = daysBetween(today, weightTarget.targetDate!);
              const diff = weightTarget.targetValue - latestTrend;
              const perWeek = (diff / days) * 7;
              const kcalPerDay = (diff * KCAL_PER_KG) / days;
              const pct = Math.abs(perWeek / latestTrend) * 100;
              return (
                <Note tone={pct > 1 ? "warn" : "info"}>
                  Reaching {formatWeight(weightTarget.targetValue, units)} by {formatDate(`${weightTarget.targetDate}T12:00:00Z`, "UTC", "short")} needs{" "}
                  {wFmt(Math.abs(perWeek))} {weightUnit(units)}/week ({pct.toFixed(2)}% of body weight), an average energy {diff < 0 ? "deficit" : "surplus"} of about{" "}
                  {formatNumber(Math.abs(kcalPerDay))} kcal/day (≈7,700 kcal per kg; real-world losses usually slow over time as expenditure adapts).
                  {pct > 1 ? " Rates above ~1% of body weight per week increase muscle loss; consider a later date." : ""}
                </Note>
              );
            })()
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}
