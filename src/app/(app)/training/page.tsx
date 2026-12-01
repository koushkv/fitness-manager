import Link from "next/link";
import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/dal";
import { getAthleteContext } from "@/lib/server/athlete";
import { activitiesBetween, type LightActivity } from "@/lib/server/queries";
import { loadFor } from "@/lib/server/derived";
import { addTo, emptyTotals, inGroup } from "@/lib/server/totals";
import { SPORT_GROUPS, sportFamily, type Sport } from "@/lib/analysis/sports";
import { addDays, formatDate, formatDistance, formatDuration, formatNumber, localDateKey, weekStart, zonedTimeToUtc } from "@/lib/format";
import { Card, PageHeader, Select } from "@/components/ui";

export const metadata: Metadata = { title: "Training Log" };

const FAMILY_COLOR: Record<string, string> = {
  run: "#0a8575",
  ride: "#2f6fe4",
  foot: "#d99a1c",
  swim: "#14a3c7",
  strength: "#8a4fd8",
  other: "#d9468f",
};

export default async function TrainingLogPage({ searchParams }: PageProps<"/training">) {
  const user = await requireUser();
  const ctx = await getAthleteContext(user.id);
  const sp = await searchParams;
  const weeks = Math.min(104, Math.max(4, Number(sp.weeks) || 12));
  const group = typeof sp.sport === "string" ? sp.sport : "all";
  const metric = sp.metric === "distance" || sp.metric === "load" ? sp.metric : "time";

  const today = localDateKey(new Date(), ctx.tz);
  const thisWeek = weekStart(today, ctx.weekStartsOn);
  const firstWeek = addDays(thisWeek, -7 * (weeks - 1));
  const from = zonedTimeToUtc(firstWeek, "00:00", ctx.tz);
  const to = zonedTimeToUtc(addDays(thisWeek, 7), "00:00", ctx.tz);
  const acts = (await activitiesBetween(user.id, from, to)).filter((a) => inGroup(a.sport, group));

  const byDay = new Map<string, LightActivity[]>();
  for (const a of acts) {
    const d = localDateKey(a.startTime, ctx.tz);
    byDay.set(d, [...(byDay.get(d) ?? []), a]);
  }
  const value = (a: LightActivity) =>
    metric === "distance" ? a.distanceM : metric === "load" ? (loadFor(a, ctx)?.load ?? 0) : a.movingS;
  const maxVal = Math.max(1, ...acts.map(value));
  const weekList = Array.from({ length: weeks }, (_, i) => addDays(thisWeek, -7 * i));
  const dayNames = Array.from({ length: 7 }, (_, i) =>
    new Date(`${addDays(thisWeek, i)}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }),
  );
  const qs = (patch: Record<string, string | number>) => {
    const u = new URLSearchParams({ weeks: String(weeks), sport: group, metric, ...Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, String(v)])) });
    return `/training?${u}`;
  };

  return (
    <div>
      <PageHeader title="Training Log" subtitle="Every session, week by week. Bubble size shows the selected metric." />
      <form className="mb-4 flex flex-wrap gap-2" action="/training">
        <input type="hidden" name="weeks" value={weeks} />
        <Select name="sport" defaultValue={group} className="h-9 w-auto py-1">
          <option value="all">All sports</option>
          {SPORT_GROUPS.map((g) => (
            <option key={g.key} value={g.key}>
              {g.label}
            </option>
          ))}
        </Select>
        <Select name="metric" defaultValue={metric} className="h-9 w-auto py-1">
          <option value="time">Size by time</option>
          <option value="distance">Size by distance</option>
          <option value="load">Size by training load</option>
        </Select>
        <button type="submit" className="h-9 rounded-md border border-line bg-white px-3 text-sm font-medium hover:bg-canvas">
          Apply
        </button>
        <div className="ml-auto flex flex-wrap items-center gap-3 text-xs text-muted">
          {Object.entries({ run: "Run", ride: "Ride", foot: "Walk/Hike", swim: "Swim", strength: "Strength", other: "Other" }).map(([k, l]) => (
            <span key={k} className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: FAMILY_COLOR[k] }} /> {l}
            </span>
          ))}
        </div>
      </form>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[820px] table-fixed text-sm">
          <thead>
            <tr className="border-b border-line text-xs text-muted">
              <th className="w-28 px-3 py-2 text-left font-medium">Week</th>
              {dayNames.map((d) => (
                <th key={d} className="py-2 font-medium">
                  {d}
                </th>
              ))}
              <th className="w-40 px-3 py-2 text-right font-medium">Totals</th>
            </tr>
          </thead>
          <tbody>
            {weekList.map((ws) => {
              const tot = emptyTotals();
              let load = 0;
              const days = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
              for (const d of days) for (const a of byDay.get(d) ?? []) {
                addTo(tot, a);
                load += loadFor(a, ctx)?.load ?? 0;
              }
              return (
                <tr key={ws} className="border-b border-line/70 align-middle">
                  <td className="px-3 py-3 text-xs text-muted">{formatDate(`${ws}T12:00:00Z`, "UTC", "short")}</td>
                  {days.map((d) => {
                    const list = byDay.get(d) ?? [];
                    return (
                      <td key={d} className={`py-2 text-center ${d === today ? "bg-brand-50/50" : ""}`}>
                        <div className="flex min-h-14 flex-wrap items-center justify-center gap-1">
                          {list.map((a) => {
                            const v = value(a);
                            const size = 14 + Math.sqrt(v / maxVal) * 40;
                            const fam = sportFamily(a.sport as Sport);
                            return (
                              <Link
                                key={a.id}
                                href={`/activities/${a.id}`}
                                title={`${a.name} · ${formatDuration(a.movingS)}${a.distanceM ? ` · ${formatDistance(a.distanceM, ctx.units)}` : ""}`}
                                className="flex items-center justify-center rounded-full text-[10px] font-semibold text-white opacity-90 transition hover:opacity-100"
                                style={{ width: size, height: size, background: FAMILY_COLOR[fam] ?? "#999" }}
                              >
                                {size > 30 ? (metric === "distance" ? formatDistance(a.distanceM, ctx.units, 0).split(" ")[0] : metric === "load" ? formatNumber(v) : formatDuration(a.movingS, { compact: true }).split(" ")[0]) : ""}
                              </Link>
                            );
                          })}
                        </div>
                      </td>
                    );
                  })}
                  <td className="tabular px-3 py-2 text-right text-xs">
                    {tot.count ? (
                      <>
                        <div className="font-semibold text-ink">{formatDuration(tot.movingS, { compact: true })}</div>
                        <div className="text-muted">
                          {tot.distanceM > 0 ? formatDistance(tot.distanceM, ctx.units, 1) : ""} {load > 0 ? `· load ${formatNumber(load)}` : ""}
                        </div>
                      </>
                    ) : (
                      <span className="text-faint">Rest</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
      <div className="mt-4 text-center">
        {weeks < 104 ? (
          <Link href={qs({ weeks: Math.min(104, weeks + 12) })} className="text-sm font-medium text-brand-700 hover:underline">
            Show 12 more weeks
          </Link>
        ) : null}
      </div>
    </div>
  );
}
