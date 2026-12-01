import Link from "next/link";
import type { Metadata } from "next";
import { and, desc, eq, gte } from "drizzle-orm";
import { db } from "@/lib/db";
import { activities, strengthSets } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/dal";
import { getAthleteContext } from "@/lib/server/athlete";
import { estimate1RM, exerciseGroup } from "@/lib/analysis/strength";
import { addDays, formatDate, formatDuration, formatWeight, localDateKey, weekStart, weightValue, weightUnit } from "@/lib/format";
import { ButtonLink, Card, CardBody, CardHeader, EmptyState, PageHeader } from "@/components/ui";
import { BarsChart } from "@/components/charts/Charts";

export const metadata: Metadata = { title: "Strength" };

const GROUP_COLORS: Record<string, string> = {
  legs: "#0a8575",
  back: "#2f6fe4",
  chest: "#e0483e",
  shoulders: "#d99a1c",
  arms: "#8a4fd8",
  core: "#14a3c7",
  full_body: "#d9468f",
  other: "#9aa1ab",
};

export default async function StrengthPage() {
  const user = await requireUser();
  const ctx = await getAthleteContext(user.id);
  const today = localDateKey(new Date(), ctx.tz);
  const [sets, sessions] = await Promise.all([
    db.select().from(strengthSets).where(eq(strengthSets.userId, user.id)).orderBy(desc(strengthSets.performedAt)),
    db
      .select({ id: activities.id, name: activities.name, startTime: activities.startTime, movingS: activities.movingS, rpe: activities.rpe })
      .from(activities)
      .where(and(eq(activities.userId, user.id), eq(activities.sport, "strength"), gte(activities.startTime, new Date(Date.now() - 365 * 86400000))))
      .orderBy(desc(activities.startTime))
      .limit(30),
  ]);
  if (!sets.length && !sessions.length) {
    return (
      <div>
        <PageHeader title="Strength" />
        <Card>
          <EmptyState title="No strength workouts yet" action={<ButtonLink href="/strength/new">Log a workout</ButtonLink>}>
            Track sets, reps and weight to see estimated one-rep maxes, weekly volume per muscle group and projections toward your lift
            targets.
          </EmptyState>
        </Card>
      </div>
    );
  }

  // per-exercise records
  const byEx = new Map<string, { best1rm: number; bestAt: Date; heaviest: number; heaviestReps: number; sets: number; last: Date }>();
  for (const s of sets) {
    if (s.isWarmup) continue;
    const e = s.weightKg > 0 ? estimate1RM(s.weightKg, s.reps) : null;
    const cur = byEx.get(s.exercise) ?? { best1rm: 0, bestAt: s.performedAt, heaviest: 0, heaviestReps: 0, sets: 0, last: s.performedAt };
    cur.sets++;
    if (s.performedAt > cur.last) cur.last = s.performedAt;
    if (e && e.reliable && e.value > cur.best1rm) {
      cur.best1rm = e.value;
      cur.bestAt = s.performedAt;
    }
    if (s.weightKg > cur.heaviest || (s.weightKg === cur.heaviest && s.reps > cur.heaviestReps)) {
      cur.heaviest = s.weightKg;
      cur.heaviestReps = s.reps;
    }
    byEx.set(s.exercise, cur);
  }
  // weekly volume (kg × reps) per muscle group, last 12 weeks
  const thisWeek = weekStart(today, ctx.weekStartsOn);
  const weeks = Array.from({ length: 12 }, (_, i) => addDays(thisWeek, -7 * (11 - i)));
  const groups = new Set<string>();
  const vol = new Map<string, Record<string, number>>();
  const hardSets = new Map<string, Record<string, number>>();
  for (const s of sets) {
    if (s.isWarmup) continue;
    const ws = weekStart(localDateKey(s.performedAt, ctx.tz), ctx.weekStartsOn);
    if (ws < weeks[0]) continue;
    const g = exerciseGroup(s.exercise);
    groups.add(g);
    const row = vol.get(ws) ?? {};
    row[g] = (row[g] ?? 0) + weightValue(s.weightKg, ctx.units) * s.reps;
    vol.set(ws, row);
    const hs = hardSets.get(g) ?? {};
    if (ws === thisWeek || ws === addDays(thisWeek, -7)) hs[ws] = (hs[ws] ?? 0) + 1;
    hardSets.set(g, hs);
  }
  const chart = weeks.map((w) => ({
    label: new Date(`${w}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }),
    ...Object.fromEntries([...groups].map((g) => [g, Math.round(vol.get(w)?.[g] ?? 0)])),
  }));

  return (
    <div className="space-y-5">
      <PageHeader title="Strength" actions={<ButtonLink href="/strength/new">Log workout</ButtonLink>} />
      <Card>
        <CardHeader title="Weekly volume load" subtitle={`Sets × reps × weight (${weightUnit(ctx.units)}), warm-ups excluded`} />
        <CardBody>
          <BarsChart data={chart} stacked series={[...groups].map((g) => ({ key: g, label: g.replace("_", " "), color: GROUP_COLORS[g] ?? "#999" }))} yFormat="int" yUnit={weightUnit(ctx.units)} />
          <div className="mt-3 flex flex-wrap gap-3 text-xs text-muted">
            {[...groups].map((g) => (
              <span key={g}>
                {g.replace("_", " ")}: <b className="text-ink">{hardSets.get(g)?.[thisWeek] ?? 0}</b> working sets this week ({hardSets.get(g)?.[addDays(thisWeek, -7)] ?? 0} last week)
              </span>
            ))}
          </div>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Exercise records" subtitle="Estimated 1RM from sets of ≤12 reps (Epley/Brzycki average)" />
        <div className="overflow-x-auto">
          <table className="tabular w-full min-w-[640px] text-sm">
            <thead className="bg-canvas text-left text-xs text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">Exercise</th>
                <th className="px-2 py-2 font-medium">Best est. 1RM</th>
                <th className="px-2 py-2 font-medium">Relative</th>
                <th className="px-2 py-2 font-medium">Heaviest set</th>
                <th className="px-2 py-2 font-medium">Working sets</th>
                <th className="px-4 py-2 font-medium">Last done</th>
              </tr>
            </thead>
            <tbody>
              {[...byEx.entries()]
                .sort((a, b) => b[1].sets - a[1].sets)
                .map(([ex, r]) => (
                  <tr key={ex} className="border-t border-line">
                    <td className="px-4 py-2 font-medium">{ex}</td>
                    <td className="px-2 py-2">{r.best1rm ? `${formatWeight(r.best1rm, ctx.units)} · ${formatDate(r.bestAt, ctx.tz, "short")}` : "–"}</td>
                    <td className="px-2 py-2 text-muted">{r.best1rm && ctx.weight ? `${(r.best1rm / ctx.weight.value).toFixed(2)}× BW` : "–"}</td>
                    <td className="px-2 py-2 text-muted">{r.heaviest ? `${r.heaviestReps} × ${formatWeight(r.heaviest, ctx.units)}` : "bodyweight"}</td>
                    <td className="px-2 py-2 text-muted">{r.sets}</td>
                    <td className="px-4 py-2 text-muted">{formatDate(r.last, ctx.tz, "short")}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card>
        <CardHeader title="Recent sessions" action={<Link href="/insights" className="text-xs font-medium text-brand-700">Lift projections</Link>} />
        <ul className="divide-y divide-line">
          {sessions.map((s) => (
            <li key={s.id} className="flex justify-between px-4 py-2 text-sm">
              <Link href={`/activities/${s.id}`} className="font-medium hover:text-brand-700">
                {s.name}
              </Link>
              <span className="text-muted">
                {formatDate(s.startTime, ctx.tz, "short")} · {formatDuration(s.movingS, { compact: true })}
                {s.rpe ? ` · RPE ${s.rpe}` : ""}
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
