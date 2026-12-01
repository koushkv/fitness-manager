import Link from "next/link";
import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/dal";
import { getAthleteContext } from "@/lib/server/athlete";
import { getFitnessTimeline } from "@/lib/server/queries";
import { trainingStatus } from "@/lib/analysis/status";
import { dailyLoadForTargetCtl, formLabel, projectFitness } from "@/lib/analysis/load";
import { addDays, daysBetween, formatNumber, localDateKey } from "@/lib/format";
import { Badge, ButtonLink, Card, CardBody, CardHeader, EmptyState, Input, Note, PageHeader, Stat, TabLinks } from "@/components/ui";
import { TimeSeriesChart } from "@/components/charts/Charts";
import { LOAD_SOURCE_LABEL } from "@/lib/server/derived";

export const metadata: Metadata = { title: "Fitness & Freshness" };

const RANGES: Record<string, number> = { "30d": 30, "90d": 90, "6m": 182, "1y": 365, all: 100000 };

export default async function FitnessPage({ searchParams }: PageProps<"/fitness">) {
  const user = await requireUser();
  const ctx = await getAthleteContext(user.id);
  const sp = await searchParams;
  const range = typeof sp.range === "string" && sp.range in RANGES ? sp.range : "90d";
  const timeline = await getFitnessTimeline(ctx);
  if (!timeline || !timeline.series.some((p) => p.load > 0)) {
    return (
      <div>
        <PageHeader title="Fitness & Freshness" />
        <Card>
          <EmptyState title="No training load yet" action={<ButtonLink href="/upload">Add activities</ButtonLink>}>
            Training load needs heart rate (with max and resting HR in settings), power with an FTP, running pace with a
            threshold pace, or a perceived-effort rating on the activity.
          </EmptyState>
        </Card>
      </div>
    );
  }
  const today = localDateKey(new Date(), ctx.tz);
  const series = timeline.series;
  const cutoff = addDays(today, -RANGES[range]);
  const shown = series.filter((p) => p.date >= cutoff);
  const status = trainingStatus(series)!;
  const last = series[series.length - 1];
  const form = formLabel(last.tsb);

  // projection: next 28 days at the recent average daily load
  const avgDaily = status.chronicWeekly / 7;
  const proj = projectFitness(last, 28, avgDaily, new Date(`${today}T00:00:00Z`));
  const projByDate = new Map(proj.map((p) => [p.date, p]));

  // optional target planning
  const targetCtl = Number(sp.targetCtl);
  const targetDate = typeof sp.targetDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.targetDate) ? sp.targetDate : null;
  let plan: { daily: number; weekly: number; days: number; ramp: number } | null = null;
  if (targetCtl > 0 && targetDate && targetDate > today) {
    const days = daysBetween(today, targetDate);
    const daily = dailyLoadForTargetCtl(last.ctl, targetCtl, days);
    plan = { daily, weekly: daily * 7, days, ramp: ((targetCtl - last.ctl) / days) * 7 };
  }

  const data = [
    ...shown.map((p) => ({ x: Date.parse(`${p.date}T00:00:00Z`), ctl: p.ctl, atl: p.atl, tsb: p.tsb, load: p.load || null, pctl: null as number | null })),
    ...proj.map((p) => ({ x: Date.parse(`${p.date}T00:00:00Z`), ctl: null, atl: null, tsb: null, load: null, pctl: p.ctl })),
  ];
  // connect projection to today
  if (data.length) {
    const idx = shown.length - 1;
    if (idx >= 0) data[idx].pctl = data[idx].ctl;
  }
  const recentDays = [...series].reverse().slice(0, 10).filter((p) => p.load > 0);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Fitness & Freshness"
        subtitle="Banister impulse–response model: Fitness = 42-day weighted load, Fatigue = 7-day weighted load, Form = Fitness − Fatigue (yesterday)."
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <Stat label="Fitness (CTL)" value={formatNumber(last.ctl)} sub={`${status.rampPerWeek >= 0 ? "+" : ""}${status.rampPerWeek.toFixed(1)} in 7 days`} size="lg" />
        </Card>
        <Card className="p-4">
          <Stat label="Fatigue (ATL)" value={formatNumber(last.atl)} size="lg" />
        </Card>
        <Card className="p-4">
          <Stat label="Form (TSB)" value={formatNumber(last.tsb)} sub={form.label} size="lg" />
        </Card>
        <Card className="p-4">
          <div className="text-xl font-semibold">{status.status.label}</div>
          <div className="text-xs text-muted">Training status</div>
          <div className="mt-1 text-[11px] text-faint">{status.status.detail}</div>
        </Card>
      </div>

      <TabLinks
        active={range}
        tabs={Object.keys(RANGES).map((k) => ({ key: k, label: k === "all" ? "All time" : k.toUpperCase(), href: `/fitness?range=${k}` }))}
      />
      <Card>
        <CardHeader title="Fitness, fatigue and form" subtitle="Dashed line: fitness projected 4 weeks ahead if you keep your 4-week average load" />
        <CardBody>
          <TimeSeriesChart
            height={320}
            yFormat="int"
            data={data}
            todayX={Date.parse(`${today}T00:00:00Z`)}
            series={[
              { key: "load", label: "Daily load", color: "#c8ccd3", type: "bar", yAxis: "right" },
              { key: "ctl", label: "Fitness", color: "#2f6fe4", type: "area" },
              { key: "atl", label: "Fatigue", color: "#d9468f", strokeWidth: 1.5 },
              { key: "tsb", label: "Form", color: "#d99a1c", strokeWidth: 1.5 },
              { key: "pctl", label: "Projected fitness", color: "#2f6fe4", dashed: true, strokeWidth: 1.5 },
            ]}
            rightFormat="int"
            refLines={[{ y: 0, label: "", color: "#c8ccd3" }]}
          />
          <div className="mt-2 grid gap-1 text-[11px] text-muted sm:grid-cols-5">
            <span><b className="text-ink">Form &gt; 25</b> transition / detraining</span>
            <span><b className="text-ink">5 to 25</b> fresh — race ready</span>
            <span><b className="text-ink">−10 to 5</b> neutral</span>
            <span><b className="text-ink">−30 to −10</b> optimal training</span>
            <span><b className="text-ink">&lt; −30</b> high overtraining risk</span>
          </div>
        </CardBody>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Load management" subtitle="Rolling-sum acute:chronic workload ratio and Foster's monotony & strain" />
          <CardBody className="grid grid-cols-2 gap-4">
            <Stat label="Last 7 days load" value={formatNumber(status.acute7)} />
            <Stat label="4-week weekly average" value={formatNumber(status.chronicWeekly)} />
            <Stat
              label="Acute:chronic ratio"
              value={status.acwr !== null ? status.acwr.toFixed(2) : "–"}
              sub={status.acwr === null ? "needs 3 weeks of data" : status.acwr > 1.5 ? "above 1.5 – injury-risk zone" : status.acwr >= 0.8 ? "0.8–1.3 is the usual sweet spot" : "below 0.8 – detraining"}
            />
            <Stat
              label="Suggested load next 7 days"
              value={status.weeklyRange ? `${formatNumber(status.weeklyRange[0])}–${formatNumber(status.weeklyRange[1])}` : "–"}
              sub="keeps the ratio at 0.8–1.3"
            />
            <Stat label="Monotony (7 d)" value={status.monotony !== null ? status.monotony.toFixed(2) : "–"} sub="mean ÷ SD of daily load; > 2 is high" />
            <Stat label="Strain (7 d)" value={status.strain !== null ? formatNumber(status.strain) : "–"} sub="weekly load × monotony" />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Plan a fitness target" subtitle="Daily load required to reach a fitness (CTL) value by a date" />
          <CardBody>
            <form className="flex flex-wrap items-end gap-2" action="/fitness">
              <input type="hidden" name="range" value={range} />
              <label className="text-xs">
                <span className="mb-1 block text-muted">Target fitness</span>
                <Input name="targetCtl" type="number" min={1} max={300} defaultValue={targetCtl > 0 ? targetCtl : Math.round(last.ctl + 10)} className="h-9 w-28 py-1" />
              </label>
              <label className="text-xs">
                <span className="mb-1 block text-muted">By date</span>
                <Input name="targetDate" type="date" min={addDays(today, 1)} defaultValue={targetDate ?? addDays(today, 56)} className="h-9 py-1" />
              </label>
              <button type="submit" className="h-9 rounded-md bg-brand-600 px-3 text-sm font-medium text-white hover:bg-brand-700">
                Calculate
              </button>
            </form>
            {plan ? (
              <div className="mt-4 space-y-2 text-sm">
                <p>
                  Average <b>{formatNumber(plan.daily)}</b> load per day (≈ <b>{formatNumber(plan.weekly)}</b> per week) for{" "}
                  {plan.days} days, a ramp of <b>{plan.ramp.toFixed(1)}</b> fitness points per week.
                </p>
                {plan.daily < 0 ? (
                  <Note>That target is below where fitness will decay to on its own; any training keeps you above it.</Note>
                ) : plan.ramp > 8 ? (
                  <Note tone="warn">Ramp rates above roughly 5–8 CTL points per week are generally considered aggressive and raise injury and illness risk.</Note>
                ) : (
                  <Note>Ramp rate within the commonly recommended range. Taper (reduce load) in the last 7–14 days to arrive with positive form.</Note>
                )}
              </div>
            ) : (
              <p className="mt-3 text-xs text-muted">
                Your projected fitness in 4 weeks at your current average load: <b>{formatNumber(projByDate.get(addDays(today, 28))?.ctl ?? last.ctl)}</b>.
              </p>
            )}
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Recent training days" />
        <ul className="divide-y divide-line">
          {recentDays.map((p) => (
            <li key={p.date} className="px-4 py-2 text-sm">
              <div className="flex justify-between">
                <span className="font-medium">{new Date(`${p.date}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })}</span>
                <span className="tabular text-muted">
                  load {formatNumber(p.load)} · fitness {formatNumber(p.ctl)} · form {formatNumber(p.tsb)}
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap gap-2 text-xs">
                {(timeline.byDay.get(p.date) ?? []).map((x) => (
                  <Link key={x.id} href={`/activities/${x.id}`} className="text-brand-700 hover:underline">
                    {x.name} ({formatNumber(x.load)}, {LOAD_SOURCE_LABEL[x.source]?.split(" (")[0]})
                  </Link>
                ))}
              </div>
            </li>
          ))}
        </ul>
      </Card>
      {timeline.activitiesWithoutLoad ? (
        <Note>
          {timeline.activitiesWithoutLoad} of {timeline.totalActivities} activities contribute no load because they have no heart rate,
          power, pace threshold or effort rating. Add a perceived effort to them, or set your{" "}
          <Link href="/settings" className="font-medium underline">
            max/resting heart rate and thresholds
          </Link>
          .
        </Note>
      ) : null}
      <p className="text-xs text-faint">
        Load scale: 100 ≈ one hour at threshold. Sources in priority order: power (TSS, needs FTP) → heart rate (hrTSS from Banister TRIMP,
        normalised to one hour at LTHR) → running pace (rTSS from normalized graded pace) → perceived effort. <Badge>Current settings</Badge>{" "}
        are applied to your whole history so the curve stays consistent.
      </p>
    </div>
  );
}
