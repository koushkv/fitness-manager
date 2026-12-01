import { notFound } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";
import { and, eq, gte } from "drizzle-orm";
import { Download, Sparkles, Trophy } from "lucide-react";
import { db } from "@/lib/db";
import { activities, gear } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/dal";
import { getAthleteContext } from "@/lib/server/athlete";
import {
  bestEffortsWithRank,
  getActivity,
  getStreams,
  matchedActivities,
  segmentEffortsForActivity,
  strengthSetsForActivity,
} from "@/lib/server/queries";
import { caloriesFor, CALORIE_SOURCE_LABEL, loadFor, LOAD_SOURCE_LABEL, sportOf } from "@/lib/server/derived";
import { activityInsights } from "@/lib/server/insights";
import { buildChartData } from "@/lib/analysis/chartData";
import { sportFamily, sportLabel, usesPace, movingSpeedThreshold, type Sport } from "@/lib/analysis/sports";
import { timeInZones } from "@/lib/analysis/hr";
import { paceZones, speedZoneTimes } from "@/lib/analysis/zones";
import { bestEffortLabel } from "@/lib/analysis/summarize";
import { estimateVo2maxFromWindows, vdot } from "@/lib/analysis/vo2";
import { estimate1RM } from "@/lib/analysis/strength";
import { POWER_CURVE_DURATIONS } from "@/lib/analysis/power";
import {
  distanceUnit,
  elevationUnit,
  elevationValue,
  formatDateTime,
  formatDistance,
  formatDuration,
  formatElevation,
  formatNumber,
  formatPace,
  formatSpeed,
  formatSwimPace,
  formatTemp,
  formatWeight,
  distanceValue,
  paceSeconds,
  speedValue,
} from "@/lib/format";
import { Badge, Card, CardBody, CardHeader, Note, Stat } from "@/components/ui";
import { ActivityAnalysis } from "@/components/activity/ActivityAnalysis";
import { SportIcon } from "@/components/activity/SportIcon";
import { ZoneBars } from "@/components/activity/ZoneBars";
import { DeleteActivityButton, EditActivityButton, SegmentCreator } from "@/components/activity/ActivityControls";
import { PowerCurveChart, TimeSeriesChart } from "@/components/charts/Charts";

export async function generateMetadata({ params }: PageProps<"/activities/[id]">): Promise<Metadata> {
  const user = await requireUser();
  const { id } = await params;
  const a = await getActivity(user.id, id);
  return { title: a?.name ?? "Activity" };
}

export default async function ActivityPage({ params }: PageProps<"/activities/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const a = await getActivity(user.id, id);
  if (!a) notFound();
  const ctx = await getAthleteContext(user.id);
  const units = ctx.units;
  const sport = sportOf(a);
  const family = sportFamily(sport);
  const pace = usesPace(sport);

  const since90 = new Date(a.startTime.getTime() - 90 * 86400000);
  const [streams, efforts, matched, segEfforts, sets, gearRows, recent] = await Promise.all([
    getStreams(a.id),
    bestEffortsWithRank(user.id, a.id),
    matchedActivities(user.id, a),
    segmentEffortsForActivity(user.id, a.id),
    family === "strength" ? strengthSetsForActivity(user.id, a.id) : Promise.resolve([]),
    db.select({ id: gear.id, name: gear.name, retired: gear.retired }).from(gear).where(eq(gear.userId, user.id)),
    db
      .select({
        id: activities.id,
        sport: activities.sport,
        movingS: activities.movingS,
        elapsedS: activities.elapsedS,
        distanceM: activities.distanceM,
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
      .where(and(eq(activities.userId, user.id), gte(activities.startTime, since90))),
  ]);
  const recentSameFamily = recent.filter((r) => sportFamily(r.sport as Sport) === family && r.id !== a.id);

  const chart = streams ? buildChartData(streams, { gapApplies: family === "run" || family === "foot" }) : null;
  const load = loadFor(a, ctx);
  const kcal = caloriesFor(a, ctx);
  const insights = activityInsights({
    activity: a,
    ctx,
    efforts,
    matched,
    recentSameFamily,
    segmentPRs: segEfforts.map((s) => ({ name: s.name, rank: s.rank, elapsedS: s.elapsedS })),
  });
  const hrZ = a.hrHistogram && ctx.hrZones ? timeInZones(a.hrHistogram, ctx.hrZones) : null;
  const pwrZ = a.powerHistogram && ctx.powerZones ? timeInZones(a.powerHistogram, ctx.powerZones) : null;
  const pZones = family === "run" ? paceZones(ctx.thresholdSpeed?.value ?? null) : null;
  const paceZ = pZones && streams ? speedZoneTimes(streams, pZones, movingSpeedThreshold(sport)) : null;
  const vo2 = family === "run" ? estimateVo2maxFromWindows(a.steadyWindows, ctx.maxHr?.value, ctx.restingHr?.value) : null;
  const cadMult = family === "run" && (a.avgCadence ?? 0) < 120 ? 2 : 1;
  const splits = units === "imperial" ? a.splitsImperial : a.splitsMetric;
  const fastestSplit = splits?.length ? Math.max(...splits.map((s) => s.avgSpeed)) : 0;
  const isSwim = family === "swim";
  const fmtPace = (v: number | null | undefined) => (isSwim ? formatSwimPace(v, units) : formatPace(v, units));

  const headline: { label: string; value: string }[] = [];
  if (a.distanceM > 0) headline.push({ label: "Distance", value: formatDistance(a.distanceM, units) });
  headline.push({ label: "Moving time", value: formatDuration(a.movingS) });
  if (a.distanceM > 0 && a.avgSpeed) headline.push({ label: pace ? "Pace" : "Avg speed", value: pace ? fmtPace(a.avgSpeed) : formatSpeed(a.avgSpeed, units) });
  if (a.elevationGainM !== null && a.distanceM > 0) headline.push({ label: "Elevation", value: formatElevation(a.elevationGainM, units) });
  if (load) headline.push({ label: "Training load", value: formatNumber(load.load) });

  const details: { label: string; value: string; sub?: string }[] = [];
  details.push({ label: "Elapsed time", value: formatDuration(a.elapsedS) });
  if (pace && a.gapSpeed) details.push({ label: "Grade adjusted pace", value: formatPace(a.gapSpeed, units) });
  if (a.maxSpeed) details.push({ label: pace ? "Best pace" : "Max speed", value: pace ? fmtPace(a.maxSpeed) : formatSpeed(a.maxSpeed, units) });
  if (a.avgHr) details.push({ label: "Avg heart rate", value: `${Math.round(a.avgHr)} bpm` });
  if (a.maxHr) details.push({ label: "Max heart rate", value: `${Math.round(a.maxHr)} bpm` });
  if (a.avgPower) details.push({ label: family === "run" ? "Avg running power" : "Avg power", value: `${Math.round(a.avgPower)} W` });
  if (a.normalizedPower) details.push({ label: "Normalized power", value: `${Math.round(a.normalizedPower)} W` });
  if (a.normalizedPower && ctx.ftp && family === "ride")
    details.push({ label: "Intensity factor", value: (a.normalizedPower / ctx.ftp.value).toFixed(2), sub: `FTP ${ctx.ftp.value} W` });
  if (a.normalizedPower && ctx.weight && family === "ride")
    details.push({ label: "W/kg (NP)", value: (a.normalizedPower / ctx.weight.value).toFixed(2) });
  if (a.maxPower) details.push({ label: "Max power", value: `${Math.round(a.maxPower)} W` });
  if (a.avgCadence) details.push({ label: "Avg cadence", value: `${Math.round(a.avgCadence * cadMult)} ${cadMult === 2 ? "spm" : family === "ride" ? "rpm" : "spm"}` });
  if (kcal) details.push({ label: "Calories", value: `${formatNumber(kcal.kcal)} kcal`, sub: CALORIE_SOURCE_LABEL[kcal.source] });
  if (load) details.push({ label: "Load source", value: LOAD_SOURCE_LABEL[load.source], sub: load.trimp ? `TRIMP ${load.trimp.toFixed(0)}` : load.intensity ? `IF ${load.intensity.toFixed(2)}` : undefined });
  if (a.efficiencyFactor) details.push({ label: "Efficiency factor", value: a.efficiencyFactor.toFixed(2), sub: family === "ride" ? "NP ÷ avg HR" : "NGP (m/min) ÷ avg HR" });
  if (a.decouplingPct !== null) details.push({ label: "Aerobic decoupling", value: `${a.decouplingPct.toFixed(1)}%`, sub: family === "ride" ? "Pw:HR" : "Pa:HR" });
  if (vo2) details.push({ label: "VO2max estimate", value: vo2.value.toFixed(1), sub: `from ${vo2.minutes.toFixed(0)} min of steady running` });
  if (a.avgTemp !== null) details.push({ label: "Avg temperature", value: formatTemp(a.avgTemp, units) });
  if (a.rpe) details.push({ label: "Perceived effort", value: `${a.rpe}/10` });
  const gearName = gearRows.find((g) => g.id === a.gearId)?.name;
  if (gearName) details.push({ label: "Gear", value: gearName });

  // power curve for this activity vs all-time best (last 365 days)
  let curveData: { d: number; [k: string]: number | null }[] | null = null;
  if (a.powerCurve?.length) {
    const yearRows = await db
      .select({ curve: activities.powerCurve, sport: activities.sport })
      .from(activities)
      .where(and(eq(activities.userId, user.id), gte(activities.startTime, new Date(Date.now() - 365 * 86400000))));
    const best = new Map<number, number>();
    for (const r of yearRows) {
      if (!r.curve || sportFamily(r.sport as Sport) !== family) continue;
      for (const [d, w] of r.curve) if (w > (best.get(d) ?? 0)) best.set(d, w);
    }
    const mine = new Map(a.powerCurve);
    curveData = POWER_CURVE_DURATIONS.filter((d) => mine.has(d)).map((d) => ({ d, this: mine.get(d) ?? null, best: best.get(d) ?? null }));
  }

  return (
    <div className="space-y-5">
      {/* header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700">
            <SportIcon sport={a.sport} className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <p className="text-xs text-muted">
              {formatDateTime(a.startTime, ctx.tz)} · {sportLabel(a.sport)}
              {a.device ? ` · ${a.device}` : ""}
            </p>
            <h1 className="text-2xl font-bold tracking-tight">{a.name}</h1>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {a.workoutType ? <Badge tone="info">{a.workoutType === "long" ? "Long" : a.workoutType[0].toUpperCase() + a.workoutType.slice(1)}</Badge> : null}
              {efforts.filter((e) => e.rank === 1).length ? (
                <Badge tone="gold">
                  <Trophy className="h-3 w-3" /> {efforts.filter((e) => e.rank === 1).length} PR
                </Badge>
              ) : null}
              {a.trainer ? <Badge>Indoor</Badge> : null}
              <Badge>{a.source === "apple_health" ? "Apple Health" : a.source.toUpperCase()}</Badge>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <EditActivityButton
            activity={{
              id: a.id,
              name: a.name,
              sport: a.sport,
              description: a.description,
              privateNotes: a.privateNotes,
              workoutType: a.workoutType,
              gearId: a.gearId,
              rpe: a.rpe,
              trainer: a.trainer,
            }}
            gearOptions={gearRows.filter((g) => !g.retired || g.id === a.gearId)}
          />
          {streams ? (
            <a
              href={`/api/activities/${a.id}/export`}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-white px-3 text-sm font-medium shadow-sm hover:bg-canvas"
            >
              <Download className="h-3.5 w-3.5" /> GPX
            </a>
          ) : null}
          <DeleteActivityButton id={a.id} />
        </div>
      </div>

      {a.description ? <p className="whitespace-pre-line text-sm text-ink">{a.description}</p> : null}

      <Card>
        <CardBody className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {headline.map((h) => (
            <Stat key={h.label} label={h.label} value={h.value} size="lg" />
          ))}
        </CardBody>
        <div className="grid grid-cols-2 gap-x-6 gap-y-3 border-t border-line px-4 py-4 sm:grid-cols-3 lg:grid-cols-5">
          {details.map((d) => (
            <Stat key={d.label} label={d.label} value={d.value} sub={d.sub} size="sm" />
          ))}
        </div>
      </Card>

      {insights.length ? (
        <Card>
          <CardHeader
            title={
              <span className="flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-brand-600" /> Insights
              </span>
            }
            subtitle="Generated from your own data with transparent rules — no guesses."
          />
          <ul className="divide-y divide-line">
            {insights.map((i, k) => (
              <li key={k} className="flex gap-3 px-4 py-3">
                <span
                  className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${i.tone === "positive" ? "bg-brand-500" : i.tone === "caution" ? "bg-amber-500" : "bg-slate-400"}`}
                />
                <div>
                  <p className="text-sm font-semibold">{i.title}</p>
                  <p className="text-sm text-muted">{i.detail}</p>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {chart ? (
        <Card>
          <CardHeader title="Analysis" />
          <CardBody>
            <ActivityAnalysis data={chart} units={units} usesPace={pace && !isSwim} cadenceMultiplier={cadMult} />
          </CardBody>
        </Card>
      ) : (
        <Note>This activity has no recorded streams (manual entry or summary-only import), so there are no charts or map.</Note>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        {splits?.length ? (
          <Card>
            <CardHeader title={`Splits (per ${isSwim ? (units === "imperial" ? "100 yd" : "100 m") : distanceUnit(units)})`} />
            <div className="max-h-[28rem] overflow-auto">
              <table className="tabular w-full text-sm">
                <thead className="sticky top-0 bg-white text-left text-xs text-muted">
                  <tr className="border-b border-line">
                    <th className="px-4 py-2 font-medium">#</th>
                    <th className="px-2 py-2 font-medium">{pace ? "Pace" : "Speed"}</th>
                    <th className="hidden px-2 py-2 sm:table-cell" />
                    {pace && !isSwim ? <th className="px-2 py-2 font-medium">GAP</th> : null}
                    <th className="px-2 py-2 font-medium">Elev</th>
                    <th className="px-2 py-2 font-medium">HR</th>
                  </tr>
                </thead>
                <tbody>
                  {splits.map((s) => (
                    <tr key={s.index} className="border-b border-line/60">
                      <td className="px-4 py-1.5 text-muted">
                        {s.index}
                        {s.distanceM < (isSwim ? 90 : 900) ? <span className="text-[10px]"> ({distanceValue(s.distanceM, units).toFixed(2)})</span> : null}
                      </td>
                      <td className="px-2 py-1.5 font-medium">{pace ? fmtPace(s.avgSpeed) : formatSpeed(s.avgSpeed, units)}</td>
                      <td className="hidden w-1/3 px-2 py-1.5 sm:table-cell">
                        <div className="h-3 rounded-sm bg-pace/70" style={{ width: `${fastestSplit ? (s.avgSpeed / fastestSplit) * 100 : 0}%` }} />
                      </td>
                      {pace && !isSwim ? <td className="px-2 py-1.5 text-muted">{s.gapSpeed ? formatPace(s.gapSpeed, units, false) : "–"}</td> : null}
                      <td className="px-2 py-1.5 text-muted">
                        {s.elevDiffM !== null ? `${s.elevDiffM >= 0 ? "+" : ""}${Math.round(elevationValue(s.elevDiffM, units))}` : "–"}
                      </td>
                      <td className="px-2 py-1.5 text-muted">{s.avgHr ?? "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        ) : null}

        {a.laps && a.laps.length > 1 ? (
          <Card>
            <CardHeader title="Laps" subtitle="As recorded by your device" />
            <div className="max-h-[28rem] overflow-auto">
              <table className="tabular w-full text-sm">
                <thead className="sticky top-0 bg-white text-left text-xs text-muted">
                  <tr className="border-b border-line">
                    <th className="px-4 py-2 font-medium">Lap</th>
                    <th className="px-2 py-2 font-medium">Distance</th>
                    <th className="px-2 py-2 font-medium">Time</th>
                    <th className="px-2 py-2 font-medium">{pace ? "Pace" : "Speed"}</th>
                    <th className="px-2 py-2 font-medium">HR</th>
                    {a.laps.some((l) => l.avgPower) ? <th className="px-2 py-2 font-medium">Power</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {a.laps.map((l, i) => {
                    const time = l.timerS ?? l.elapsedS;
                    const v = l.distanceM && time ? l.distanceM / time : null;
                    return (
                      <tr key={i} className="border-b border-line/60">
                        <td className="px-4 py-1.5 text-muted">{i + 1}</td>
                        <td className="px-2 py-1.5">{l.distanceM ? formatDistance(l.distanceM, units) : "–"}</td>
                        <td className="px-2 py-1.5">{formatDuration(time)}</td>
                        <td className="px-2 py-1.5 font-medium">{v ? (pace ? fmtPace(v) : formatSpeed(v, units)) : "–"}</td>
                        <td className="px-2 py-1.5 text-muted">{l.avgHr ? Math.round(l.avgHr) : "–"}</td>
                        {a.laps!.some((x) => x.avgPower) ? <td className="px-2 py-1.5 text-muted">{l.avgPower ? Math.round(l.avgPower) : "–"}</td> : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        ) : null}

        {efforts.length ? (
          <Card>
            <CardHeader title="Best efforts" subtitle="Fastest time over each distance within this activity, ranked against all your activities" />
            <table className="tabular w-full text-sm">
              <tbody>
                {efforts.map((e) => (
                  <tr key={e.key} className="border-b border-line/60">
                    <td className="px-4 py-2 font-medium">{bestEffortLabel(e.key)}</td>
                    <td className="px-2 py-2">{formatDuration(e.elapsedS)}</td>
                    <td className="px-2 py-2 text-muted">{fmtPace(e.distanceM / e.elapsedS)}</td>
                    <td className="px-2 py-2 text-muted">{family === "run" && e.distanceM >= 1500 ? `VDOT ${vdot(e.distanceM, e.elapsedS)?.toFixed(1)}` : ""}</td>
                    <td className="px-4 py-2 text-right">
                      {e.rank === 1 ? <Badge tone="gold">PR</Badge> : e.rank === 2 ? <Badge tone="silver">2nd</Badge> : e.rank === 3 ? <Badge tone="bronze">3rd</Badge> : <span className="text-xs text-faint">#{e.rank}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        ) : null}

        {hrZ && ctx.hrZones ? (
          <Card>
            <CardHeader
              title="Heart rate zones"
              subtitle={`Method: ${ctx.profile.hrZoneMethod === "hrr" ? "heart-rate reserve" : ctx.profile.hrZoneMethod === "lthr" ? "% of LTHR" : ctx.profile.hrZoneMethod === "custom" ? "custom" : "% of max HR"} · max HR ${ctx.maxHr?.value ?? "–"}${ctx.maxHr?.source !== "profile" ? " (estimated)" : ""}`}
            />
            <CardBody>
              <ZoneBars zones={ctx.hrZones} seconds={hrZ} formatRange={(z) => (z.max === Infinity ? `> ${z.min} bpm` : z.min === 0 ? `< ${z.max} bpm` : `${z.min}–${z.max} bpm`)} />
            </CardBody>
          </Card>
        ) : null}

        {paceZ && pZones ? (
          <Card>
            <CardHeader title="Pace zones" subtitle={`Relative to threshold pace ${formatPace(ctx.thresholdSpeed?.value, units)}${ctx.thresholdSpeed?.source === "estimated" ? " (from your VDOT)" : ""}`} />
            <CardBody>
              <ZoneBars
                zones={pZones}
                seconds={paceZ}
                formatRange={(z) =>
                  z.max === Infinity ? `< ${formatPace(z.min, units, false)}` : z.min === 0 ? `> ${formatPace(z.max, units, false)}` : `${formatPace(z.max, units, false)}–${formatPace(z.min, units, false)}`
                }
              />
            </CardBody>
          </Card>
        ) : null}

        {pwrZ && ctx.powerZones ? (
          <Card>
            <CardHeader title="Power zones" subtitle={`Coggan zones · FTP ${ctx.ftp?.value} W${ctx.ftp?.source === "estimated" ? " (estimated)" : ""}`} />
            <CardBody>
              <ZoneBars zones={ctx.powerZones} seconds={pwrZ} formatRange={(z) => (z.max === Infinity ? `> ${z.min} W` : `${z.min}–${z.max} W`)} />
            </CardBody>
          </Card>
        ) : null}

        {curveData ? (
          <Card>
            <CardHeader title="Power curve" subtitle="This activity vs your best over the last 365 days" />
            <CardBody>
              <PowerCurveChart
                data={curveData}
                series={[
                  { key: "this", label: "This activity", color: "#8a4fd8" },
                  { key: "best", label: "365-day best", color: "#c8ccd3" },
                ]}
              />
            </CardBody>
          </Card>
        ) : null}

        {segEfforts.length ? (
          <Card>
            <CardHeader title="Segments" />
            <table className="tabular w-full text-sm">
              <tbody>
                {segEfforts.map((s) => (
                  <tr key={s.id} className="border-b border-line/60">
                    <td className="px-4 py-2">
                      <Link href={`/segments/${s.segmentId}`} className="font-medium hover:text-brand-700">
                        {s.name}
                      </Link>
                      <div className="text-xs text-muted">{formatDistance(s.distanceM, units)}</div>
                    </td>
                    <td className="px-2 py-2">{formatDuration(s.elapsedS)}</td>
                    <td className="px-2 py-2 text-muted">{s.avgHr ? `${Math.round(s.avgHr)} bpm` : ""}</td>
                    <td className="px-4 py-2 text-right">
                      {s.rank === 1 ? <Badge tone="gold">PR</Badge> : <span className="text-xs text-muted">#{s.rank} of {s.total}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        ) : null}

        {sets.length ? (
          <Card className="lg:col-span-2">
            <CardHeader title="Sets" subtitle="Estimated 1RM: average of Epley and Brzycki (≤10 reps)" />
            <table className="tabular w-full text-sm">
              <thead className="text-left text-xs text-muted">
                <tr className="border-b border-line">
                  <th className="px-4 py-2 font-medium">Exercise</th>
                  <th className="px-2 py-2 font-medium">Set</th>
                  <th className="px-2 py-2 font-medium">Reps × weight</th>
                  <th className="px-2 py-2 font-medium">RPE</th>
                  <th className="px-4 py-2 text-right font-medium">Est. 1RM</th>
                </tr>
              </thead>
              <tbody>
                {sets.map((s) => {
                  const e = s.weightKg > 0 ? estimate1RM(s.weightKg, s.reps) : null;
                  return (
                    <tr key={s.id} className="border-b border-line/60">
                      <td className="px-4 py-1.5 font-medium">
                        {s.exercise}
                        {s.isWarmup ? <span className="ml-1 text-xs text-muted">(warm-up)</span> : null}
                      </td>
                      <td className="px-2 py-1.5 text-muted">{s.setIndex}</td>
                      <td className="px-2 py-1.5">
                        {s.reps} × {s.weightKg > 0 ? formatWeight(s.weightKg, units) : "bodyweight"}
                      </td>
                      <td className="px-2 py-1.5 text-muted">{s.rpe ?? "–"}</td>
                      <td className="px-4 py-1.5 text-right">{e && !s.isWarmup ? `${formatWeight(e.value, units)}${e.reliable ? "" : "*"}` : "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="px-4 py-2 text-xs text-muted">
              Volume load: {formatWeight(sets.filter((s) => !s.isWarmup).reduce((acc, s) => acc + s.reps * s.weightKg, 0), units, 0)}
              {sets.some((s) => s.reps > 12) ? " · * estimate from >12 reps is unreliable" : ""}
            </p>
          </Card>
        ) : null}
      </div>

      {matched.length ? (
        <Card>
          <CardHeader title={`Matched activities (${matched.length + 1})`} subtitle="Same route within ±7% distance — your progress on this course" />
          <CardBody>
            <TimeSeriesChart
              height={200}
              yFormat={pace ? "duration" : "dec1"}
              reversed={pace}
              data={[...matched, a]
                .sort((x, y) => x.startTime.getTime() - y.startTime.getTime())
                .map((m) => ({
                  x: m.startTime.getTime(),
                  v: m.avgSpeed ? (pace ? paceSeconds(m.avgSpeed, units) : speedValue(m.avgSpeed, units)) : null,
                }))}
              series={[{ key: "v", label: pace ? `Pace /${distanceUnit(units)}` : `Speed`, color: "#2f6fe4" }]}
            />
          </CardBody>
          <table className="tabular w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr className="border-y border-line">
                <th className="px-4 py-2 font-medium">Date</th>
                <th className="px-2 py-2 font-medium">Moving time</th>
                <th className="px-2 py-2 font-medium">{pace ? "Pace" : "Speed"}</th>
                <th className="px-2 py-2 font-medium">Avg HR</th>
              </tr>
            </thead>
            <tbody>
              {[...matched, a]
                .sort((x, y) => y.startTime.getTime() - x.startTime.getTime())
                .slice(0, 15)
                .map((m) => (
                  <tr key={m.id} className={`border-b border-line/60 ${m.id === a.id ? "bg-brand-50/50" : ""}`}>
                    <td className="px-4 py-1.5">
                      <Link href={`/activities/${m.id}`} className="hover:text-brand-700">
                        {formatDateTime(m.startTime, ctx.tz)}
                      </Link>
                    </td>
                    <td className="px-2 py-1.5">{formatDuration(m.movingS)}</td>
                    <td className="px-2 py-1.5">{pace ? fmtPace(m.avgSpeed) : formatSpeed(m.avgSpeed, units)}</td>
                    <td className="px-2 py-1.5 text-muted">{m.avgHr ? Math.round(m.avgHr) : "–"}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </Card>
      ) : null}

      {chart?.route && chart.d && chart.lat && chart.lng ? (
        <Card>
          <details>
            <summary className="cursor-pointer px-4 py-3 text-[15px] font-semibold">Create a segment from this activity</summary>
            <div className="border-t border-line p-4">
              <SegmentCreator
                activityId={a.id}
                t={chart.t}
                d={chart.d}
                lat={chart.lat}
                lng={chart.lng}
                route={chart.route}
                units={units}
              />
            </div>
          </details>
        </Card>
      ) : null}

      {a.privateNotes ? (
        <Card>
          <CardHeader title="Private notes" />
          <CardBody>
            <p className="whitespace-pre-line text-sm">{a.privateNotes}</p>
          </CardBody>
        </Card>
      ) : null}

      <p className="text-xs text-faint">
        {a.sourceFileName ? `Source: ${a.sourceFileName}. ` : ""}
        Elevation {a.elevationGainM !== null ? `${Math.round(elevationValue(a.elevationGainM, units))} ${elevationUnit(units)}` : "–"}
        {a.elevationLossM !== null ? ` up / ${Math.round(elevationValue(a.elevationLossM, units))} ${elevationUnit(units)} down` : ""}.
      </p>
    </div>
  );
}
