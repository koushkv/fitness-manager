import Link from "next/link";
import type { Metadata } from "next";
import { and, asc, count, desc, eq, ilike, inArray, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { activities } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/dal";
import { getAthleteContext } from "@/lib/server/athlete";
import { loadFor } from "@/lib/server/derived";
import { SPORT_GROUPS, sportsInGroup, usesPace, type Sport } from "@/lib/analysis/sports";
import { formatDate, formatDistance, formatDuration, formatElevation, formatNumber, formatPace, formatSpeed } from "@/lib/format";
import { ButtonLink, Card, EmptyState, Input, PageHeader, Select } from "@/components/ui";
import { SportIcon } from "@/components/activity/SportIcon";

export const metadata: Metadata = { title: "My Activities" };

const PAGE = 50;
const SORTS = {
  date_desc: desc(activities.startTime),
  date_asc: asc(activities.startTime),
  distance: desc(activities.distanceM),
  time: desc(activities.movingS),
  elevation: sql`${activities.elevationGainM} desc nulls last`,
} as const;

export default async function ActivitiesPage({ searchParams }: PageProps<"/activities">) {
  const user = await requireUser();
  const ctx = await getAthleteContext(user.id);
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const group = typeof sp.sport === "string" ? sp.sport : "all";
  const sortKey = (typeof sp.sort === "string" && sp.sort in SORTS ? sp.sort : "date_desc") as keyof typeof SORTS;
  const page = Math.max(1, Number(sp.page) || 1);

  const where: SQL[] = [eq(activities.userId, user.id)];
  const sports = sportsInGroup(group);
  if (sports) where.push(inArray(activities.sport, sports));
  if (q) where.push(ilike(activities.name, `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`));
  const cond = and(...where);

  const [rows, [{ n }], totals] = await Promise.all([
    db
      .select({
        id: activities.id,
        name: activities.name,
        sport: activities.sport,
        startTime: activities.startTime,
        movingS: activities.movingS,
        elapsedS: activities.elapsedS,
        distanceM: activities.distanceM,
        elevationGainM: activities.elevationGainM,
        avgSpeed: activities.avgSpeed,
        avgHr: activities.avgHr,
        hrHistogram: activities.hrHistogram,
        normalizedPower: activities.normalizedPower,
        ngpSpeed: activities.ngpSpeed,
        rpe: activities.rpe,
        deviceCalories: activities.deviceCalories,
        avgPower: activities.avgPower,
        gapSpeed: activities.gapSpeed,
      })
      .from(activities)
      .where(cond)
      .orderBy(SORTS[sortKey], desc(activities.startTime))
      .limit(PAGE)
      .offset((page - 1) * PAGE),
    db.select({ n: count() }).from(activities).where(cond),
    db
      .select({
        dist: sql<number>`coalesce(sum(${activities.distanceM}),0)`,
        time: sql<number>`coalesce(sum(${activities.movingS}),0)`,
        elev: sql<number>`coalesce(sum(${activities.elevationGainM}),0)`,
      })
      .from(activities)
      .where(cond),
  ]);
  const pages = Math.max(1, Math.ceil(n / PAGE));
  const qs = (p: number) => {
    const u = new URLSearchParams();
    if (q) u.set("q", q);
    if (group !== "all") u.set("sport", group);
    if (sortKey !== "date_desc") u.set("sort", sortKey);
    if (p > 1) u.set("page", String(p));
    const s = u.toString();
    return s ? `/activities?${s}` : "/activities";
  };

  return (
    <div>
      <PageHeader
        title="My Activities"
        subtitle={`${n.toLocaleString()} activities · ${formatDistance(Number(totals[0].dist), ctx.units, 0)} · ${formatDuration(Number(totals[0].time), { compact: true })} · ${formatElevation(Number(totals[0].elev), ctx.units)}`}
        actions={<ButtonLink href="/upload">Add activity</ButtonLink>}
      />
      <form className="mb-4 flex flex-wrap gap-2" action="/activities">
        <Input name="q" defaultValue={q} placeholder="Search titles" className="h-9 max-w-xs py-1" />
        <Select name="sport" defaultValue={group} className="h-9 w-auto py-1">
          <option value="all">All sports</option>
          {SPORT_GROUPS.map((g) => (
            <option key={g.key} value={g.key}>
              {g.label}
            </option>
          ))}
        </Select>
        <Select name="sort" defaultValue={sortKey} className="h-9 w-auto py-1">
          <option value="date_desc">Newest first</option>
          <option value="date_asc">Oldest first</option>
          <option value="distance">Longest distance</option>
          <option value="time">Longest time</option>
          <option value="elevation">Most elevation</option>
        </Select>
        <button type="submit" className="h-9 rounded-md border border-line bg-white px-3 text-sm font-medium hover:bg-canvas">
          Apply
        </button>
      </form>
      <Card className="overflow-hidden">
        {rows.length === 0 ? (
          <EmptyState title={n === 0 && !q && group === "all" ? "No activities yet" : "Nothing matches"} action={<ButtonLink href="/upload">Upload your first activity</ButtonLink>}>
            Upload FIT, GPX or TCX files, import your Apple Health export, or add an activity manually.
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="tabular w-full min-w-[720px] text-sm">
              <thead className="bg-canvas text-left text-xs text-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">Sport</th>
                  <th className="px-2 py-2 font-medium">Date</th>
                  <th className="px-2 py-2 font-medium">Title</th>
                  <th className="px-2 py-2 font-medium">Time</th>
                  <th className="px-2 py-2 font-medium">Distance</th>
                  <th className="px-2 py-2 font-medium">Pace / speed</th>
                  <th className="px-2 py-2 font-medium">Elevation</th>
                  <th className="px-2 py-2 font-medium">Avg HR</th>
                  <th className="px-4 py-2 text-right font-medium">Load</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const load = loadFor(r, ctx);
                  const pace = usesPace(r.sport as Sport);
                  return (
                    <tr key={r.id} className="border-t border-line hover:bg-canvas/60">
                      <td className="px-4 py-2 text-muted">
                        <SportIcon sport={r.sport} className="h-4 w-4" />
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-muted">{formatDate(r.startTime, ctx.tz, "short")}</td>
                      <td className="max-w-[18rem] truncate px-2 py-2">
                        <Link href={`/activities/${r.id}`} className="font-medium text-ink hover:text-brand-700">
                          {r.name}
                        </Link>
                      </td>
                      <td className="px-2 py-2">{formatDuration(r.movingS)}</td>
                      <td className="px-2 py-2">{r.distanceM > 0 ? formatDistance(r.distanceM, ctx.units) : "–"}</td>
                      <td className="px-2 py-2 text-muted">
                        {r.distanceM > 0 && r.avgSpeed ? (pace ? formatPace(r.avgSpeed, ctx.units) : formatSpeed(r.avgSpeed, ctx.units)) : "–"}
                      </td>
                      <td className="px-2 py-2 text-muted">{r.elevationGainM !== null && r.distanceM > 0 ? formatElevation(r.elevationGainM, ctx.units) : "–"}</td>
                      <td className="px-2 py-2 text-muted">{r.avgHr ? Math.round(r.avgHr) : "–"}</td>
                      <td className="px-4 py-2 text-right">{load ? formatNumber(load.load) : "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {pages > 1 ? (
        <div className="mt-4 flex items-center justify-between text-sm">
          {page > 1 ? <Link href={qs(page - 1)} className="font-medium text-brand-700">← Newer</Link> : <span />}
          <span className="text-muted">
            Page {page} of {pages}
          </span>
          {page < pages ? <Link href={qs(page + 1)} className="font-medium text-brand-700">Older →</Link> : <span />}
        </div>
      ) : null}
    </div>
  );
}
