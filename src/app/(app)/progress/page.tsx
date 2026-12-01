import Link from "next/link";
import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { Trash2 } from "lucide-react";
import { db } from "@/lib/db";
import { goals } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/dal";
import { deleteGoal } from "@/lib/actions/goals";
import { getAthleteContext } from "@/lib/server/athlete";
import { activitiesBetween } from "@/lib/server/queries";
import { loadFor } from "@/lib/server/derived";
import { addTo, emptyTotals, goalProgress, inGroup, type Totals } from "@/lib/server/totals";
import { SPORT_GROUPS } from "@/lib/analysis/sports";
import {
  addDays,
  distanceUnit,
  distanceValue,
  elevationUnit,
  elevationValue,
  formatDistance,
  formatDuration,
  formatElevation,
  formatNumber,
  localDateKey,
  weekStart,
} from "@/lib/format";
import { Card, CardBody, CardHeader, PageHeader, ProgressBar, Select, Stat } from "@/components/ui";
import { BarsChart, TimeSeriesChart } from "@/components/charts/Charts";
import { GoalForm } from "./GoalForm";

export const metadata: Metadata = { title: "Progress & Goals" };

export default async function ProgressPage({ searchParams }: PageProps<"/progress">) {
  const user = await requireUser();
  const ctx = await getAthleteContext(user.id);
  const sp = await searchParams;
  const group = typeof sp.sport === "string" ? sp.sport : "all";
  const metric = (["distance", "time", "elevation", "count", "load"].includes(String(sp.metric)) ? sp.metric : "distance") as string;
  const today = localDateKey(new Date(), ctx.tz);
  const year = Number(today.slice(0, 4));
  const since = new Date(Date.UTC(year - 1, 0, 1) - 86400000 * 2);
  const [allActs, goalRows] = await Promise.all([
    activitiesBetween(user.id, since, new Date(Date.now() + 86400000)),
    db.select().from(goals).where(eq(goals.userId, user.id)),
  ]);
  const acts = allActs.filter((a) => inGroup(a.sport, group));

  const val = (t: Totals & { load: number }) =>
    metric === "distance"
      ? distanceValue(t.distanceM, ctx.units)
      : metric === "time"
        ? t.movingS / 3600
        : metric === "elevation"
          ? elevationValue(t.elevationM, ctx.units)
          : metric === "load"
            ? t.load
            : t.count;
  const unit =
    metric === "distance" ? distanceUnit(ctx.units) : metric === "time" ? "h" : metric === "elevation" ? elevationUnit(ctx.units) : metric === "load" ? "" : "";

  // weekly bars: last 16 weeks
  const thisWeek = weekStart(today, ctx.weekStartsOn);
  const weeks = Array.from({ length: 16 }, (_, i) => addDays(thisWeek, -7 * (15 - i)));
  const weekTot = new Map(weeks.map((w) => [w, { ...emptyTotals(), load: 0 }]));
  // monthly: last 12 months
  const months: string[] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(year, Number(today.slice(5, 7)) - 1 - i, 1));
    months.push(d.toISOString().slice(0, 7));
  }
  const monthTot = new Map(months.map((m) => [m, { ...emptyTotals(), load: 0 }]));
  // cumulative this year vs last year by day of year
  const cumThis = new Map<number, number>();
  const cumLast = new Map<number, number>();
  const ytd = { ...emptyTotals(), load: 0 };
  const lastYtd = { ...emptyTotals(), load: 0 };
  const doy = (d: string) => Math.floor((Date.parse(`${d}T00:00:00Z`) - Date.UTC(Number(d.slice(0, 4)), 0, 1)) / 86400000);
  const todayDoy = doy(today);
  for (const a of acts) {
    const d = localDateKey(a.startTime, ctx.tz);
    const load = loadFor(a, ctx)?.load ?? 0;
    const ws = weekStart(d, ctx.weekStartsOn);
    const w = weekTot.get(ws);
    if (w) {
      addTo(w, a);
      w.load += load;
    }
    const m = monthTot.get(d.slice(0, 7));
    if (m) {
      addTo(m, a);
      m.load += load;
    }
    const one = { ...emptyTotals(), load };
    addTo(one, a);
    const v = val(one);
    const y = Number(d.slice(0, 4));
    if (y === year) {
      cumThis.set(doy(d), (cumThis.get(doy(d)) ?? 0) + v);
      addTo(ytd, a);
      ytd.load += load;
    } else if (y === year - 1) {
      cumLast.set(doy(d), (cumLast.get(doy(d)) ?? 0) + v);
      if (doy(d) <= todayDoy) {
        addTo(lastYtd, a);
        lastYtd.load += load;
      }
    }
  }
  let ct = 0,
    cl = 0;
  const cumData: Record<string, number | null>[] = [];
  for (let i = 0; i < 366; i++) {
    ct += cumThis.get(i) ?? 0;
    cl += cumLast.get(i) ?? 0;
    cumData.push({ x: Date.UTC(year, 0, 1) + i * 86400000, thisYear: i <= todayDoy ? ct : null, lastYear: cl });
  }
  const progress = goalProgress(goalRows, allActs, ctx);
  const fmtGoal = (m: string, v: number) =>
    m === "distance" ? formatDistance(v, ctx.units, 1) : m === "time" ? formatDuration(v, { compact: true }) : m === "elevation" ? formatElevation(v, ctx.units) : `${Math.round(v)}`;
  const metricFmt = metric === "time" || metric === "distance" ? "dec1" : "int";

  return (
    <div className="space-y-5">
      <PageHeader title="Progress & Goals" />
      <form className="flex flex-wrap gap-2" action="/progress">
        <Select name="sport" defaultValue={group} className="h-9 w-auto py-1">
          <option value="all">All sports</option>
          {SPORT_GROUPS.map((g) => (
            <option key={g.key} value={g.key}>
              {g.label}
            </option>
          ))}
        </Select>
        <Select name="metric" defaultValue={metric} className="h-9 w-auto py-1">
          <option value="distance">Distance</option>
          <option value="time">Time</option>
          <option value="elevation">Elevation</option>
          <option value="count">Activities</option>
          <option value="load">Training load</option>
        </Select>
        <button type="submit" className="h-9 rounded-md border border-line bg-white px-3 text-sm font-medium hover:bg-canvas">
          Apply
        </button>
      </form>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card className="p-4">
          <Stat label={`${year} activities`} value={ytd.count} sub={`${lastYtd.count} by this date last year`} />
        </Card>
        <Card className="p-4">
          <Stat label={`${year} distance`} value={formatDistance(ytd.distanceM, ctx.units, 0)} sub={`${formatDistance(lastYtd.distanceM, ctx.units, 0)} last year`} />
        </Card>
        <Card className="p-4">
          <Stat label={`${year} time`} value={formatDuration(ytd.movingS, { compact: true })} sub={`${formatDuration(lastYtd.movingS, { compact: true })} last year`} />
        </Card>
        <Card className="p-4">
          <Stat label={`${year} elevation`} value={formatElevation(ytd.elevationM, ctx.units)} sub={`${formatElevation(lastYtd.elevationM, ctx.units)} last year`} />
        </Card>
        <Card className="p-4">
          <Stat label={`${year} training load`} value={formatNumber(ytd.load)} sub={`${formatNumber(lastYtd.load)} last year`} />
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Last 16 weeks" />
          <CardBody>
            <BarsChart
              data={weeks.map((w) => ({
                label: new Date(`${w}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }),
                v: Math.round(val(weekTot.get(w)!) * 10) / 10,
              }))}
              series={[{ key: "v", label: metric, color: "#0fa690" }]}
              yFormat={metricFmt}
              yUnit={unit}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Last 12 months" />
          <CardBody>
            <BarsChart
              data={months.map((m) => ({
                label: new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }),
                v: Math.round(val(monthTot.get(m)!) * 10) / 10,
              }))}
              series={[{ key: "v", label: metric, color: "#2f6fe4" }]}
              yFormat={metricFmt}
              yUnit={unit}
            />
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title={`Year to date: ${year} vs ${year - 1}`} subtitle="Cumulative total by day of year" />
        <CardBody>
          <TimeSeriesChart
            data={cumData}
            series={[
              { key: "thisYear", label: String(year), color: "#0fa690", type: "area" },
              { key: "lastYear", label: String(year - 1), color: "#9aa1ab", dashed: true, strokeWidth: 1.5 },
            ]}
            yFormat={metricFmt}
            yUnit={unit}
            height={280}
          />
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Goals" subtitle="Progress uses your local calendar weeks, months and years" />
        <CardBody className="space-y-4">
          {progress.length ? (
            <div className="grid gap-4 md:grid-cols-2">
              {progress.map((p) => {
                const behind = p.projected < p.goal.target;
                const remainingDays = Math.max(1, Math.round((Date.parse(`${p.end}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000));
                const needed = Math.max(0, p.goal.target - p.value);
                return (
                  <div key={p.goal.id} className="rounded-lg border border-line p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold">
                          {p.goal.sportGroup === "all" ? "All sports" : SPORT_GROUPS.find((g) => g.key === p.goal.sportGroup)?.label} ·{" "}
                          {p.goal.period === "week" ? "Weekly" : p.goal.period === "month" ? "Monthly" : "Yearly"} {p.goal.metric === "count" ? "activities" : p.goal.metric}
                        </p>
                        <p className="tabular text-xs text-muted">
                          {fmtGoal(p.goal.metric, p.value)} of {fmtGoal(p.goal.metric, p.goal.target)} ({Math.round((p.value / p.goal.target) * 100)}%)
                        </p>
                      </div>
                      <form action={deleteGoal}>
                        <input type="hidden" name="id" value={p.goal.id} />
                        <button className="rounded p-1 text-faint hover:bg-canvas hover:text-red-600" aria-label="Delete goal">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </form>
                    </div>
                    <ProgressBar value={p.value} max={p.goal.target} className="mt-2" />
                    <p className="mt-1 text-[11px] text-muted">
                      {p.value >= p.goal.target
                        ? "Goal reached."
                        : `${fmtGoal(p.goal.metric, needed)} to go in ${remainingDays} day${remainingDays > 1 ? "s" : ""} · on pace for ${fmtGoal(p.goal.metric, p.projected)}${behind ? " (behind)" : " (ahead)"}`}
                    </p>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-muted">No goals yet.</p>
          )}
          <div className="border-t border-line pt-4">
            <GoalForm units={ctx.units} />
          </div>
        </CardBody>
      </Card>
      <p className="text-xs text-faint">
        Looking for long-term targets such as VO2max, race times, body weight or lift maxes? See{" "}
        <Link href="/insights" className="text-brand-700 hover:underline">
          Predictions &amp; Targets
        </Link>
        .
      </p>
    </div>
  );
}
