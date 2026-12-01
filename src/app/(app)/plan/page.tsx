import Link from "next/link";
import type { Metadata } from "next";
import { and, eq, gte, inArray, lt } from "drizzle-orm";
import { db } from "@/lib/db";
import { activities, targets } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/dal";
import { getAthleteContext } from "@/lib/server/athlete";
import { generatePlan, type SessionType } from "@/lib/analysis/plan";
import { vdot } from "@/lib/analysis/vo2";
import { SPORT_GROUPS } from "@/lib/analysis/sports";
import { RACE_DISTANCES } from "@/lib/server/performance";
import { addDays, formatDate, formatDistance, formatDuration, localDateKey, weekStart, zonedTimeToUtc } from "@/lib/format";
import { Badge, Card, CardBody, CardHeader, Note, PageHeader, Select } from "@/components/ui";
import { TargetForm } from "../insights/TargetForm";

export const metadata: Metadata = { title: "Training Plan" };

const TYPE_STYLE: Record<SessionType, string> = {
  rest: "bg-canvas text-faint",
  easy: "bg-brand-50 text-brand-800",
  recovery: "bg-brand-50 text-brand-800",
  strides: "bg-brand-50 text-brand-800",
  long: "bg-blue-50 text-blue-800",
  threshold: "bg-amber-50 text-amber-800",
  interval: "bg-red-50 text-red-800",
  marathon: "bg-violet-50 text-violet-800",
  race: "bg-amber-100 text-amber-900",
};

export default async function PlanPage({ searchParams }: PageProps<"/plan">) {
  const user = await requireUser();
  const ctx = await getAthleteContext(user.id);
  const sp = await searchParams;
  const days = Math.min(7, Math.max(3, Number(sp.days) || 5));
  const today = localDateKey(new Date(), ctx.tz);
  const races = (await db.select().from(targets).where(and(eq(targets.userId, user.id), eq(targets.kind, "race"))))
    .filter((t) => t.targetDate && t.targetDate >= today && t.distanceM)
    .sort((a, b) => a.targetDate!.localeCompare(b.targetDate!));
  const race = races.find((r) => r.id === sp.race) ?? races[0];

  if (!race) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title="Training plan" subtitle="A periodised plan built from your current running volume and fitness." />
        <Card>
          <CardHeader title="Add a goal race" subtitle="Choose “Race time”, the distance, your goal time and the race date" />
          <CardBody>
            <TargetForm units={ctx.units} exercises={[]} />
          </CardBody>
        </Card>
      </div>
    );
  }

  // anchor the plan at the week the race target was created so past weeks stay stable
  const anchor = localDateKey(race.createdAt, ctx.tz);
  const startDate = weekStart(anchor, ctx.weekStartsOn);
  const runSports = SPORT_GROUPS.find((g) => g.key === "run")!.sports;
  const before = await db
    .select({ distanceM: activities.distanceM, startTime: activities.startTime })
    .from(activities)
    .where(
      and(
        eq(activities.userId, user.id),
        inArray(activities.sport, runSports),
        gte(activities.startTime, zonedTimeToUtc(addDays(startDate, -28), "00:00", ctx.tz)),
        lt(activities.startTime, zonedTimeToUtc(startDate, "00:00", ctx.tz)),
      ),
    );
  const currentWeeklyKm = before.reduce((a, r) => a + r.distanceM, 0) / 1000 / 4;
  const longestRecentKm = Math.max(0, ...before.map((r) => r.distanceM / 1000));
  const goalVdot = vdot(race.distanceM!, race.targetValue);
  const paceVdot = ctx.currentVdot && goalVdot ? Math.min(goalVdot, ctx.currentVdot.value + 2) : (ctx.currentVdot?.value ?? goalVdot);
  const plan = generatePlan({
    raceDistanceM: race.distanceM!,
    raceDate: race.targetDate!,
    startDate,
    currentWeeklyKm,
    longestRecentKm,
    daysPerWeek: days,
    vdot: paceVdot,
  });

  // actual running distance per plan week
  const actual = await db
    .select({ distanceM: activities.distanceM, startTime: activities.startTime })
    .from(activities)
    .where(and(eq(activities.userId, user.id), inArray(activities.sport, runSports), gte(activities.startTime, zonedTimeToUtc(startDate, "00:00", ctx.tz))));
  const actualByWeek = new Map<string, number>();
  for (const a of actual) {
    const ws = weekStart(localDateKey(a.startTime, ctx.tz), ctx.weekStartsOn);
    actualByWeek.set(ws, (actualByWeek.get(ws) ?? 0) + a.distanceM / 1000);
  }
  const raceLabel = RACE_DISTANCES.find((r) => Math.abs(r.m - race.distanceM!) < 1)?.label ?? `${(race.distanceM! / 1000).toFixed(1)} km`;
  const thisWeek = weekStart(today, ctx.weekStartsOn);

  return (
    <div className="space-y-5">
      <PageHeader
        title={`${raceLabel} plan`}
        subtitle={`Race on ${formatDate(`${race.targetDate}T12:00:00Z`, "UTC", "long")} · goal ${formatDuration(race.targetValue)}${goalVdot ? ` (VDOT ${goalVdot.toFixed(1)})` : ""}`}
        actions={
          <form action="/plan" className="flex items-center gap-2">
            <input type="hidden" name="race" value={race.id} />
            {races.length > 1 ? (
              <Select name="race" defaultValue={race.id} className="h-9 w-auto py-1">
                {races.map((r) => (
                  <option key={r.id} value={r.id}>
                    {formatDate(`${r.targetDate}T12:00:00Z`, "UTC", "short")}
                  </option>
                ))}
              </Select>
            ) : null}
            <Select name="days" defaultValue={String(days)} className="h-9 w-auto py-1">
              {[3, 4, 5, 6, 7].map((d) => (
                <option key={d} value={d}>
                  {d} runs/week
                </option>
              ))}
            </Select>
            <button type="submit" className="h-9 rounded-md border border-line bg-white px-3 text-sm font-medium hover:bg-canvas">
              Update
            </button>
          </form>
        }
      />
      <Note>
        Built from your average of <b>{currentWeeklyKm.toFixed(1)} km/week</b> in the 4 weeks before the plan started (longest run{" "}
        {longestRecentKm.toFixed(1)} km). Volume rises at most 8% per week with an easier week every fourth week; paces follow Daniels&apos;
        VDOT system{paceVdot ? ` at VDOT ${paceVdot.toFixed(1)}` : " (add a hard run to get exact paces)"}
        {ctx.currentVdot && goalVdot && goalVdot > ctx.currentVdot.value + 2 ? " — capped at current fitness + 2 so workouts stay achievable" : ""}. Listen to your
        body: skip quality sessions when ill, injured or unusually fatigued.
      </Note>
      {ctx.currentVdot && goalVdot && goalVdot > ctx.currentVdot.value + 3 ? (
        <Note tone="warn">
          Your goal needs VDOT {goalVdot.toFixed(1)}, well above your current {ctx.currentVdot.value.toFixed(1)}. Consider a more conservative goal
          time ({formatDuration(race.targetValue * (goalVdot / (ctx.currentVdot.value + 2)) ** 0.8)} or slower).
        </Note>
      ) : null}
      <div className="space-y-3">
        {plan.map((w, i) => {
          const done = actualByWeek.get(w.start) ?? 0;
          const past = w.start < thisWeek;
          const current = w.start === thisWeek;
          return (
            <Card key={w.start} className={current ? "ring-2 ring-brand-300" : ""}>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2">
                <div className="flex items-center gap-2">
                  <span className="font-semibold">Week {i + 1}</span>
                  <span className="text-xs text-muted">{formatDate(`${w.start}T12:00:00Z`, "UTC", "short")}</span>
                  <Badge tone={w.phase === "race" ? "gold" : w.phase === "taper" ? "info" : w.phase === "peak" ? "danger" : w.phase === "build" ? "warn" : "neutral"}>
                    {w.phase}
                  </Badge>
                  {current ? <Badge tone="brand">this week</Badge> : null}
                </div>
                <span className="tabular text-sm">
                  planned <b>{w.km} km</b>
                  {past || current ? (
                    <span className={done >= w.km * 0.9 ? "text-brand-700" : "text-muted"}>
                      {" "}
                      · done {done.toFixed(1)} km
                    </span>
                  ) : null}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-px bg-line sm:grid-cols-7">
                {w.sessions.map((s) => (
                  <div key={s.date} className={`min-h-20 bg-white p-2 ${s.date === today ? "bg-brand-50/40" : ""}`}>
                    <div className="text-[11px] text-faint">{new Date(`${s.date}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", day: "numeric", timeZone: "UTC" })}</div>
                    <div className={`mt-1 inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold ${TYPE_STYLE[s.type]}`}>
                      {s.title}
                      {s.km ? ` · ${formatDistance(s.km * 1000, ctx.units, 0)}` : ""}
                    </div>
                    {s.description ? <p className="mt-1 text-[11px] leading-snug text-muted">{s.description}</p> : null}
                  </div>
                ))}
              </div>
            </Card>
          );
        })}
      </div>
      <p className="text-xs text-faint">
        Manage goal races on{" "}
        <Link href="/insights" className="text-brand-700 hover:underline">
          Predictions &amp; Targets
        </Link>
        .
      </p>
    </div>
  );
}
