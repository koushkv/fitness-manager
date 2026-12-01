import Link from "next/link";
import type { Metadata } from "next";
import { and, count, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { activities, bestEfforts, goals } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/dal";
import { getAthleteContext } from "@/lib/server/athlete";
import { activitiesBetween, getFitnessTimeline, recentActivities } from "@/lib/server/queries";
import { loadFor } from "@/lib/server/derived";
import { getVo2Summary, racePredictions } from "@/lib/server/performance";
import { lastSync } from "@/lib/server/sync";
import { addTo, emptyTotals, goalProgress } from "@/lib/server/totals";
import { trainingStatus } from "@/lib/analysis/status";
import { formLabel } from "@/lib/analysis/load";
import { addDays, formatDate, formatDistance, formatDuration, formatElevation, formatNumber, formatTime, localDateKey, weekStart } from "@/lib/format";
import { SPORT_GROUPS } from "@/lib/analysis/sports";
import { Badge, ButtonLink, Card, CardBody, CardHeader, EmptyState, ProgressBar, Stat } from "@/components/ui";
import { ActivityCard } from "@/components/activity/ActivityCard";
import { SportIcon } from "@/components/activity/SportIcon";

export const metadata: Metadata = { title: "Dashboard" };

const MISSING_LABEL: Record<string, string> = {
  weight: "body weight",
  maxHr: "max heart rate",
  restingHr: "resting heart rate",
  sex: "sex (for physiological formulas)",
  birthDate: "date of birth",
};

export default async function Dashboard() {
  const user = await requireUser();
  const ctx = await getAthleteContext(user.id);
  const today = localDateKey(new Date(), ctx.tz);
  const wk = weekStart(today, ctx.weekStartsOn);
  const yearStart = `${today.slice(0, 4)}-01-01`;
  const since = new Date(Date.now() - 400 * 86400000);

  const [feed, yearActs, goalRows, [{ total }], timeline, vo2, sync] = await Promise.all([
    recentActivities(user.id, 12),
    activitiesBetween(user.id, since, new Date(Date.now() + 86400000)),
    db.select().from(goals).where(eq(goals.userId, user.id)),
    db.select({ total: count() }).from(activities).where(eq(activities.userId, user.id)),
    getFitnessTimeline(ctx),
    getVo2Summary(ctx),
    lastSync(user.id),
  ]);

  if (total === 0) {
    return (
      <div className="mx-auto max-w-2xl">
        <Card>
          <EmptyState
            title={`Welcome, ${user.name.split(" ")[0]}`}
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <ButtonLink href="/upload">Upload activities</ButtonLink>
                <ButtonLink href="/upload?tab=apple" variant="secondary">
                  Import Apple Health
                </ButtonLink>
                <ButtonLink href="/settings" variant="secondary">
                  Complete your profile
                </ButtonLink>
              </div>
            }
          >
            Nothing to show yet. Everything here (fitness, records, predictions) is computed only from activities you
            add. Start by uploading files from your watch or importing your Apple Health export.
          </EmptyState>
        </Card>
      </div>
    );
  }

  const prRows = feed.length
    ? await db
        .select({ activityId: bestEfforts.activityId, key: bestEfforts.effortKey, elapsed: bestEfforts.elapsedS })
        .from(bestEfforts)
        .where(and(eq(bestEfforts.userId, user.id), inArray(bestEfforts.activityId, feed.map((f) => f.id))))
    : [];
  const bestByKey = prRows.length
    ? await db
        .select({ key: bestEfforts.effortKey, elapsed: bestEfforts.elapsedS })
        .from(bestEfforts)
        .where(and(eq(bestEfforts.userId, user.id), inArray(bestEfforts.effortKey, [...new Set(prRows.map((r) => r.key))])))
    : [];
  const minByKey = new Map<string, number>();
  for (const r of bestByKey) minByKey.set(r.key, Math.min(minByKey.get(r.key) ?? Infinity, r.elapsed));
  const prCount = (id: string) => prRows.filter((r) => r.activityId === id && r.elapsed <= (minByKey.get(r.key) ?? Infinity)).length;

  // this week & year totals
  const week = emptyTotals();
  const year = emptyTotals();
  const weekBySport = new Map<string, ReturnType<typeof emptyTotals>>();
  const days = Array.from({ length: 7 }, (_, i) => addDays(wk, i));
  const dayHas = new Map<string, string[]>();
  let weekLoad = 0;
  for (const a of yearActs) {
    const d = localDateKey(a.startTime, ctx.tz);
    if (d >= yearStart) addTo(year, a);
    if (d >= wk) {
      addTo(week, a);
      const g = SPORT_GROUPS.find((x) => x.sports.includes(a.sport as never))?.label ?? "Other";
      const t = weekBySport.get(g) ?? emptyTotals();
      addTo(t, a);
      weekBySport.set(g, t);
      dayHas.set(d, [...(dayHas.get(d) ?? []), a.sport]);
      weekLoad += loadFor(a, ctx)?.load ?? 0;
    }
  }
  const status = timeline ? trainingStatus(timeline.series) : null;
  const form = status ? formLabel(status.tsb) : null;
  const progress = goalProgress(goalRows, yearActs, ctx);
  const preds = racePredictions(ctx);
  const vo2Value = vo2.hrCurrent?.value ?? vo2.deviceLatest?.value ?? null;

  return (
    <div className="grid gap-5 lg:grid-cols-[280px_1fr_300px]">
      {/* left column */}
      <aside className="space-y-4">
        <Card>
          <CardBody>
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 text-lg font-bold text-brand-800">
                {user.name.split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="truncate font-bold">{user.name}</p>
                <p className="text-xs text-muted">{total.toLocaleString()} activities</p>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2 border-t border-line pt-3">
              <Stat label={`${today.slice(0, 4)} acts`} value={year.count} size="sm" />
              <Stat label="Distance" value={formatDistance(year.distanceM, ctx.units, 0)} size="sm" />
              <Stat label="Time" value={formatDuration(year.movingS, { compact: true })} size="sm" />
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="This week" />
          <CardBody className="space-y-3">
            <div className="flex justify-between">
              {days.map((d) => {
                const has = dayHas.get(d);
                return (
                  <div key={d} className="flex flex-col items-center gap-1">
                    <span className="text-[10px] text-faint">
                      {new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "narrow", timeZone: "UTC" })}
                    </span>
                    <span
                      className={`flex h-7 w-7 items-center justify-center rounded-full ${has ? "bg-brand-600 text-white" : d === today ? "border-2 border-brand-300" : "bg-canvas"}`}
                    >
                      {has ? <SportIcon sport={has[0]} className="h-3.5 w-3.5" /> : null}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="grid grid-cols-3 gap-2">
              <Stat label="Distance" value={formatDistance(week.distanceM, ctx.units, 1)} size="sm" />
              <Stat label="Time" value={formatDuration(week.movingS, { compact: true })} size="sm" />
              <Stat label="Elevation" value={formatElevation(week.elevationM, ctx.units)} size="sm" />
            </div>
            {[...weekBySport.entries()].map(([g, t]) => (
              <div key={g} className="flex justify-between text-xs text-muted">
                <span>
                  {g} · {t.count}
                </span>
                <span className="tabular">
                  {t.distanceM > 0 ? `${formatDistance(t.distanceM, ctx.units, 1)} · ` : ""}
                  {formatDuration(t.movingS, { compact: true })}
                </span>
              </div>
            ))}
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold">Apple Health sync</p>
              <Link href="/settings/sync" className="text-xs font-medium text-brand-700">
                {sync ? "Status" : "Set up"}
              </Link>
            </div>
            <p className="mt-1 text-xs text-muted">
              {sync
                ? `Last received ${formatDate(sync.createdAt, ctx.tz, "weekday")} ${formatTime(sync.createdAt, ctx.tz)} · ${sync.status === "ok" ? "OK" : sync.status}`
                : "Send Apple Watch workouts and health data here automatically."}
            </p>
          </CardBody>
        </Card>
        {ctx.missing.length ? (
          <Card className="border-amber-200 bg-amber-50/50">
            <CardBody>
              <p className="text-sm font-semibold">Improve accuracy</p>
              <p className="mt-1 text-xs text-muted">
                Add your {ctx.missing.map((m) => MISSING_LABEL[m] ?? m).join(", ")} so zones, training load, calories and
                predictions use your physiology rather than estimates.
              </p>
              <Link href="/settings" className="mt-2 inline-block text-xs font-semibold text-brand-700 hover:underline">
                Open settings →
              </Link>
            </CardBody>
          </Card>
        ) : null}
      </aside>

      {/* feed */}
      <section className="min-w-0 space-y-4">
        {feed.map((a) => (
          <ActivityCard key={a.id} a={a} units={ctx.units} tz={ctx.tz} load={loadFor(a, ctx)?.load ?? null} prs={prCount(a.id)} />
        ))}
        <div className="text-center">
          <ButtonLink href="/activities" variant="secondary">
            See all activities
          </ButtonLink>
        </div>
      </section>

      {/* right column */}
      <aside className="space-y-4">
        <Card>
          <CardHeader title="Fitness & form" action={<Link href="/fitness" className="text-xs font-medium text-brand-700">Details</Link>} />
          <CardBody>
            {status ? (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <Stat label="Fitness" value={formatNumber(status.ctl)} size="md" />
                  <Stat label="Fatigue" value={formatNumber(status.atl)} size="md" />
                  <Stat label="Form" value={formatNumber(status.tsb)} size="md" />
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <Badge tone={status.status.key === "overreaching" ? "danger" : status.status.key === "building" ? "brand" : "neutral"}>{status.status.label}</Badge>
                  {form ? <Badge tone={form.tone === "high-risk" ? "danger" : form.tone === "optimal" ? "brand" : "neutral"}>{form.label}</Badge> : null}
                </div>
                <p className="mt-2 text-xs text-muted">{status.status.detail}</p>
                {status.weeklyRange ? (
                  <div className="mt-4">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium">Load this week</span>
                      <span className="tabular text-muted">
                        {formatNumber(weekLoad)} · target {formatNumber(status.weeklyRange[0])}–{formatNumber(status.weeklyRange[1])}
                      </span>
                    </div>
                    <div className="relative mt-1.5 h-2.5 rounded-full bg-canvas">
                      {(() => {
                        const max = status.weeklyRange[1] * 1.4;
                        return (
                          <>
                            <div
                              className="absolute h-2.5 rounded-full bg-brand-100"
                              style={{ left: `${(status.weeklyRange[0] / max) * 100}%`, width: `${((status.weeklyRange[1] - status.weeklyRange[0]) / max) * 100}%` }}
                            />
                            <div className="absolute h-2.5 rounded-full bg-brand-600" style={{ width: `${Math.min(100, (weekLoad / max) * 100)}%`, opacity: 0.85 }} />
                          </>
                        );
                      })()}
                    </div>
                    <p className="mt-1 text-[11px] text-faint">Range keeps your acute:chronic load ratio between 0.8 and 1.3.</p>
                  </div>
                ) : null}
                {timeline && timeline.activitiesWithoutLoad > 0 ? (
                  <p className="mt-3 text-[11px] text-faint">
                    {timeline.activitiesWithoutLoad} activities have no heart rate, power or effort rating and add no load.
                  </p>
                ) : null}
              </>
            ) : (
              <p className="text-sm text-muted">Add activities with heart rate, power or a perceived-effort rating to see fitness and form.</p>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Performance" action={<Link href="/insights" className="text-xs font-medium text-brand-700">Predictions</Link>} />
          <CardBody className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <Stat
                label="VO2max"
                value={vo2Value ? vo2Value.toFixed(1) : "–"}
                sub={
                  vo2.hrCurrent
                    ? `HR–pace method, ${vo2.hrCurrent.runs} runs`
                    : vo2.deviceLatest
                      ? "Apple Watch"
                      : !ctx.restingHr || !ctx.maxHr
                        ? "set resting & max HR"
                        : "needs steady runs with HR"
                }
                size="md"
              />
              <Stat label="VDOT" value={ctx.currentVdot ? ctx.currentVdot.value.toFixed(1) : "–"} sub={ctx.currentVdot ? "best effort, 120 days" : "needs a hard run ≥1.5 km"} size="md" />
            </div>
            {preds ? (
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 border-t border-line pt-3 text-xs">
                {preds.slice(1).map((p) => (
                  <div key={p.key} className="flex justify-between">
                    <span className="text-muted">{p.label}</span>
                    <span className="tabular font-semibold">{formatDuration(p.vdotTime)}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Goals" action={<Link href="/progress" className="text-xs font-medium text-brand-700">Manage</Link>} />
          <CardBody className="space-y-3">
            {progress.length ? (
              progress.slice(0, 5).map((p) => {
                const fmt = (v: number) =>
                  p.goal.metric === "distance"
                    ? formatDistance(v, ctx.units, 0)
                    : p.goal.metric === "time"
                      ? formatDuration(v, { compact: true })
                      : p.goal.metric === "elevation"
                        ? formatElevation(v, ctx.units)
                        : `${Math.round(v)} activities`;
                const group = p.goal.sportGroup === "all" ? "All sports" : SPORT_GROUPS.find((g) => g.key === p.goal.sportGroup)?.label;
                return (
                  <div key={p.goal.id}>
                    <div className="flex justify-between text-xs">
                      <span className="font-medium">
                        {group} · {p.goal.period}ly {p.goal.metric}
                      </span>
                      <span className="tabular text-muted">
                        {fmt(p.value)} / {fmt(p.goal.target)}
                      </span>
                    </div>
                    <ProgressBar value={p.value} max={p.goal.target} className="mt-1" />
                    <p className="mt-0.5 text-[11px] text-faint">On pace for {fmt(p.projected)}</p>
                  </div>
                );
              })
            ) : (
              <p className="text-sm text-muted">
                No goals yet.{" "}
                <Link href="/progress" className="font-medium text-brand-700">
                  Set a weekly, monthly or yearly goal
                </Link>
                .
              </p>
            )}
          </CardBody>
        </Card>
      </aside>
    </div>
  );
}
