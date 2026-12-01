import Link from "next/link";
import type { Metadata } from "next";
import { and, asc, desc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { activities, bestEfforts } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/dal";
import { getAthleteContext } from "@/lib/server/athlete";
import { RIDE_BEST_EFFORTS, RUN_BEST_EFFORTS } from "@/lib/analysis/summarize";
import { POWER_CURVE_DURATIONS } from "@/lib/analysis/power";
import { SPORT_GROUPS } from "@/lib/analysis/sports";
import { vdot } from "@/lib/analysis/vo2";
import { formatDate, formatDistance, formatDuration, formatElevation, formatPace, formatSpeed } from "@/lib/format";
import { Badge, Card, CardBody, CardHeader, EmptyState, PageHeader, TabLinks } from "@/components/ui";
import { PowerCurveChart, TimeSeriesChart } from "@/components/charts/Charts";

export const metadata: Metadata = { title: "Personal Records" };

const DAY = 86400000;

export default async function RecordsPage({ searchParams }: PageProps<"/records">) {
  const user = await requireUser();
  const ctx = await getAthleteContext(user.id);
  const sp = await searchParams;
  const tab = sp.tab === "ride" ? "ride" : "run";
  const effortKey = typeof sp.effort === "string" ? sp.effort : "5k";
  const defs = tab === "run" ? RUN_BEST_EFFORTS : RIDE_BEST_EFFORTS;

  const efforts = await db
    .select({
      id: bestEfforts.id,
      key: bestEfforts.effortKey,
      distanceM: bestEfforts.distanceM,
      elapsedS: bestEfforts.elapsedS,
      achievedAt: bestEfforts.achievedAt,
      activityId: bestEfforts.activityId,
      name: activities.name,
    })
    .from(bestEfforts)
    .innerJoin(activities, eq(activities.id, bestEfforts.activityId))
    .where(and(eq(bestEfforts.userId, user.id), inArray(bestEfforts.effortKey, defs.map((d) => d.key))))
    .orderBy(asc(bestEfforts.elapsedS));

  const byKey = new Map<string, typeof efforts>();
  for (const e of efforts) byKey.set(e.key, [...(byKey.get(e.key) ?? []), e]);
  const now = Date.now();
  const fmtPace = (m: number, s: number) => (tab === "run" ? formatPace(m / s, ctx.units) : formatSpeed(m / s, ctx.units));

  // progression of selected effort
  const sel = byKey.get(effortKey) ?? [];
  const chronological = [...sel].sort((a, b) => a.achievedAt.getTime() - b.achievedAt.getTime());
  let running = Infinity;
  const progData = chronological.map((e) => {
    running = Math.min(running, e.elapsedS);
    return { x: e.achievedAt.getTime(), effort: e.elapsedS, best: running };
  });

  // power curves by window
  const familySports = SPORT_GROUPS.find((g) => g.key === tab)!.sports;
  const curves = await db
    .select({ curve: activities.powerCurve, startTime: activities.startTime, id: activities.id, name: activities.name })
    .from(activities)
    .where(and(eq(activities.userId, user.id), isNotNull(activities.powerCurve), inArray(activities.sport, familySports)));
  const windows = [
    { key: "all", label: "All time", since: 0, color: "#c8ccd3" },
    { key: "y", label: "Last 365 days", since: now - 365 * DAY, color: "#8a4fd8" },
    { key: "q", label: "Last 90 days", since: now - 90 * DAY, color: "#0fa690" },
    { key: "m", label: "Last 42 days", since: now - 42 * DAY, color: "#e0483e" },
  ];
  const bestBy: Record<string, Map<number, { w: number; id: string; name: string; at: Date }>> = {};
  for (const w of windows) bestBy[w.key] = new Map();
  for (const c of curves) {
    for (const [d, watts] of c.curve ?? []) {
      for (const w of windows) {
        if (c.startTime.getTime() < w.since) continue;
        const cur = bestBy[w.key].get(d);
        if (!cur || watts > cur.w) bestBy[w.key].set(d, { w: watts, id: c.id, name: c.name, at: c.startTime });
      }
    }
  }
  const curveData = POWER_CURVE_DURATIONS.filter((d) => bestBy.all.has(d)).map((d) => {
    const row: { d: number; [k: string]: number | null } = { d };
    for (const w of windows) row[w.key] = bestBy[w.key].get(d)?.w ?? null;
    return row;
  });

  // biggest
  const familyList = familySports as string[];
  const biggest = await Promise.all(
    [
      { label: "Longest distance", order: desc(activities.distanceM), fmt: (a: { distanceM: number }) => formatDistance(a.distanceM, ctx.units) },
      { label: "Longest moving time", order: desc(activities.movingS), fmt: (a: { movingS: number }) => formatDuration(a.movingS) },
      {
        label: "Most elevation gain",
        order: sql`${activities.elevationGainM} desc nulls last`,
        fmt: (a: { elevationGainM: number | null }) => formatElevation(a.elevationGainM, ctx.units),
      },
    ].map(async (b) => {
      const r = await db
        .select({ id: activities.id, name: activities.name, startTime: activities.startTime, distanceM: activities.distanceM, movingS: activities.movingS, elevationGainM: activities.elevationGainM })
        .from(activities)
        .where(and(eq(activities.userId, user.id), inArray(activities.sport, familyList)))
        .orderBy(b.order)
        .limit(1);
      return { label: b.label, row: r[0], value: r[0] ? b.fmt(r[0] as never) : null };
    }),
  );
  const fastest = await db
    .select({ id: activities.id, name: activities.name, startTime: activities.startTime, avgSpeed: activities.avgSpeed, distanceM: activities.distanceM })
    .from(activities)
    .where(and(eq(activities.userId, user.id), inArray(activities.sport, familyList), gte(activities.distanceM, tab === "run" ? 3000 : 20000), isNotNull(activities.avgSpeed)))
    .orderBy(desc(activities.avgSpeed))
    .limit(1);

  return (
    <div className="space-y-5">
      <PageHeader title="Personal Records" subtitle="Computed from every activity you've uploaded; recalculated as you add more." />
      <TabLinks
        active={tab}
        tabs={[
          { key: "run", label: "Running", href: "/records?tab=run" },
          { key: "ride", label: "Cycling", href: "/records?tab=ride" },
        ]}
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[...biggest, { label: `Fastest ${tab === "run" ? "run ≥3 km" : "ride ≥20 km"}`, row: fastest[0], value: fastest[0]?.avgSpeed ? fmtPace(fastest[0].distanceM, fastest[0].distanceM / fastest[0].avgSpeed) : null }].map((b) => (
          <Card key={b.label} className="p-4">
            <div className="text-xs text-muted">{b.label}</div>
            <div className="tabular text-xl font-semibold">{b.value ?? "–"}</div>
            {b.row ? (
              <Link href={`/activities/${b.row.id}`} className="block truncate text-xs text-brand-700 hover:underline">
                {b.row.name} · {formatDate(b.row.startTime, ctx.tz, "short")}
              </Link>
            ) : null}
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader title={tab === "run" ? "Best efforts" : "Fastest distances"} subtitle="Fastest elapsed time over each distance found anywhere inside your activities" />
        {efforts.length ? (
          <div className="overflow-x-auto">
            <table className="tabular w-full min-w-[640px] text-sm">
              <thead className="bg-canvas text-left text-xs text-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">Distance</th>
                  <th className="px-2 py-2 font-medium">Best</th>
                  <th className="px-2 py-2 font-medium">{tab === "run" ? "Pace" : "Speed"}</th>
                  {tab === "run" ? <th className="px-2 py-2 font-medium">VDOT</th> : null}
                  <th className="px-2 py-2 font-medium">Date</th>
                  <th className="px-2 py-2 font-medium">2nd / 3rd</th>
                  <th className="px-4 py-2 font-medium">Best last 90 days</th>
                </tr>
              </thead>
              <tbody>
                {defs.map((d) => {
                  const list = byKey.get(d.key) ?? [];
                  const best = list[0];
                  const recent = list.find((e) => e.achievedAt.getTime() >= now - 90 * DAY);
                  return (
                    <tr key={d.key} className={`border-t border-line ${d.key === effortKey ? "bg-brand-50/40" : ""}`}>
                      <td className="px-4 py-2 font-medium">
                        <Link href={`/records?tab=${tab}&effort=${d.key}`} className="hover:text-brand-700">
                          {d.label}
                        </Link>
                      </td>
                      <td className="px-2 py-2">
                        {best ? (
                          <Link href={`/activities/${best.activityId}`} className="font-semibold hover:text-brand-700">
                            {formatDuration(best.elapsedS)}
                          </Link>
                        ) : (
                          <span className="text-faint">–</span>
                        )}
                      </td>
                      <td className="px-2 py-2 text-muted">{best ? fmtPace(best.distanceM, best.elapsedS) : ""}</td>
                      {tab === "run" ? <td className="px-2 py-2 text-muted">{best && d.distanceM >= 1500 ? vdot(best.distanceM, best.elapsedS)?.toFixed(1) : ""}</td> : null}
                      <td className="px-2 py-2 text-muted">{best ? formatDate(best.achievedAt, ctx.tz, "short") : ""}</td>
                      <td className="px-2 py-2 text-muted">{list.slice(1, 3).map((e) => formatDuration(e.elapsedS)).join(" / ")}</td>
                      <td className="px-4 py-2 text-muted">
                        {recent ? (
                          <>
                            {formatDuration(recent.elapsedS)} {recent === best ? <Badge tone="gold">PR</Badge> : null}
                          </>
                        ) : (
                          "–"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="No best efforts yet">Upload {tab === "run" ? "runs" : "rides"} with GPS or distance data.</EmptyState>
        )}
      </Card>

      {progData.length ? (
        <Card>
          <CardHeader title={`${defs.find((d) => d.key === effortKey)?.label ?? effortKey} progression`} subtitle="Every effort (dots) and your record at each point in time (line)" />
          <CardBody>
            <TimeSeriesChart
              data={progData}
              yFormat="duration"
              reversed
              series={[
                { key: "effort", label: "Effort", color: "#9aa1ab", type: "scatter" },
                { key: "best", label: "Personal record", color: "#0a8575" },
              ]}
            />
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader title={tab === "run" ? "Running power curve" : "Power curve"} subtitle="Best average power for each duration (mean-maximal power)" />
        <CardBody>
          {curveData.length ? (
            <>
              <PowerCurveChart data={curveData} series={windows.map((w) => ({ key: w.key, label: w.label, color: w.color }))} />
              <div className="mt-4 overflow-x-auto">
                <table className="tabular w-full min-w-[560px] text-sm">
                  <thead className="text-left text-xs text-muted">
                    <tr className="border-b border-line">
                      <th className="px-2 py-1.5 font-medium">Duration</th>
                      {windows.map((w) => (
                        <th key={w.key} className="px-2 py-1.5 font-medium">
                          {w.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[5, 60, 300, 1200, 3600].filter((d) => bestBy.all.has(d)).map((d) => (
                      <tr key={d} className="border-b border-line/60">
                        <td className="px-2 py-1.5 font-medium">{d < 60 ? `${d} s` : d < 3600 ? `${d / 60} min` : "60 min"}</td>
                        {windows.map((w) => {
                          const b = bestBy[w.key].get(d);
                          return (
                            <td key={w.key} className="px-2 py-1.5">
                              {b ? (
                                <Link href={`/activities/${b.id}`} className="hover:text-brand-700">
                                  {Math.round(b.w)} W{ctx.weight ? <span className="text-xs text-muted"> · {(b.w / ctx.weight.value).toFixed(2)} W/kg</span> : null}
                                </Link>
                              ) : (
                                "–"
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {bestBy.y.get(1200) ? (
                <p className="mt-2 text-xs text-muted">
                  Estimated FTP from the last 365 days: <b>{Math.round(bestBy.y.get(1200)!.w * 0.95)} W</b> (95% of best 20-minute power).
                </p>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-muted">No {tab === "run" ? "running" : ""} power data yet. Activities recorded with a power meter appear here.</p>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
