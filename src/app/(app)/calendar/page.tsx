import Link from "next/link";
import type { Metadata } from "next";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { requireUser } from "@/lib/auth/dal";
import { getAthleteContext } from "@/lib/server/athlete";
import { activitiesBetween, type LightActivity } from "@/lib/server/queries";
import { addTo, emptyTotals } from "@/lib/server/totals";
import { addDays, formatDistance, formatDuration, formatElevation, localDateKey, weekStart, zonedTimeToUtc } from "@/lib/format";
import { Card, PageHeader, Stat } from "@/components/ui";
import { SportIcon } from "@/components/activity/SportIcon";

export const metadata: Metadata = { title: "Calendar" };

export default async function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  const user = await requireUser();
  const ctx = await getAthleteContext(user.id);
  const sp = await searchParams;
  const today = localDateKey(new Date(), ctx.tz);
  const month = typeof sp.month === "string" && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : today.slice(0, 7);
  const first = `${month}-01`;
  const nextMonthDate = new Date(`${first}T00:00:00Z`);
  nextMonthDate.setUTCMonth(nextMonthDate.getUTCMonth() + 1);
  const nextMonth = nextMonthDate.toISOString().slice(0, 7);
  const prevDate = new Date(`${first}T00:00:00Z`);
  prevDate.setUTCMonth(prevDate.getUTCMonth() - 1);
  const prevMonth = prevDate.toISOString().slice(0, 7);

  const gridStart = weekStart(first, ctx.weekStartsOn);
  const gridEnd = addDays(weekStart(addDays(`${nextMonth}-01`, -1), ctx.weekStartsOn), 7);
  const acts = await activitiesBetween(user.id, zonedTimeToUtc(gridStart, "00:00", ctx.tz), zonedTimeToUtc(gridEnd, "00:00", ctx.tz));
  const byDay = new Map<string, LightActivity[]>();
  const monthTot = emptyTotals();
  for (const a of acts) {
    const d = localDateKey(a.startTime, ctx.tz);
    byDay.set(d, [...(byDay.get(d) ?? []), a]);
    if (d.startsWith(month)) addTo(monthTot, a);
  }
  const days: string[] = [];
  for (let d = gridStart; d < gridEnd; d = addDays(d, 1)) days.push(d);
  const label = new Date(`${first}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  const dayNames = Array.from({ length: 7 }, (_, i) =>
    new Date(`${addDays(gridStart, i)}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }),
  );

  return (
    <div>
      <PageHeader
        title="Calendar"
        actions={
          <div className="flex items-center gap-2">
            <Link href={`/calendar?month=${prevMonth}`} className="rounded-md border border-line bg-white p-1.5 hover:bg-canvas" aria-label="Previous month">
              <ChevronLeft className="h-4 w-4" />
            </Link>
            <span className="min-w-36 text-center font-semibold">{label}</span>
            <Link href={`/calendar?month=${nextMonth}`} className="rounded-md border border-line bg-white p-1.5 hover:bg-canvas" aria-label="Next month">
              <ChevronRight className="h-4 w-4" />
            </Link>
            {month !== today.slice(0, 7) ? (
              <Link href="/calendar" className="text-sm font-medium text-brand-700">
                Today
              </Link>
            ) : null}
          </div>
        }
      />
      <Card className="mb-4 grid grid-cols-2 gap-4 p-4 sm:grid-cols-4">
        <Stat label="Activities" value={monthTot.count} />
        <Stat label="Distance" value={formatDistance(monthTot.distanceM, ctx.units, 1)} />
        <Stat label="Moving time" value={formatDuration(monthTot.movingS, { compact: true })} />
        <Stat label="Elevation" value={formatElevation(monthTot.elevationM, ctx.units)} />
      </Card>
      <Card className="overflow-x-auto">
        <div className="grid min-w-[760px] grid-cols-7">
          {dayNames.map((d) => (
            <div key={d} className="border-b border-line px-2 py-2 text-xs font-medium text-muted">
              {d}
            </div>
          ))}
          {days.map((d) => {
            const list = byDay.get(d) ?? [];
            const inMonth = d.startsWith(month);
            return (
              <div key={d} className={`min-h-28 border-b border-r border-line/70 p-1.5 ${inMonth ? "" : "bg-canvas/60"} ${d === today ? "ring-2 ring-inset ring-brand-400" : ""}`}>
                <div className={`mb-1 text-xs ${inMonth ? "text-ink" : "text-faint"}`}>{Number(d.slice(8))}</div>
                <div className="space-y-1">
                  {list.map((a) => (
                    <Link key={a.id} href={`/activities/${a.id}`} className="block rounded bg-brand-50 px-1.5 py-1 text-[11px] leading-tight hover:bg-brand-100">
                      <div className="flex items-center gap-1 font-semibold text-brand-800">
                        <SportIcon sport={a.sport} className="h-3 w-3 shrink-0" />
                        <span className="truncate">{a.name}</span>
                      </div>
                      <div className="tabular text-muted">
                        {a.distanceM > 0 ? `${formatDistance(a.distanceM, ctx.units, 1)} · ` : ""}
                        {formatDuration(a.movingS, { compact: true })}
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
