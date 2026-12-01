import type { Metadata } from "next";
import { and, desc, eq, gte } from "drizzle-orm";
import { Trash2 } from "lucide-react";
import { db } from "@/lib/db";
import { bodyMetrics } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/dal";
import { deleteBodyMetric } from "@/lib/actions/body";
import { getAthleteContext } from "@/lib/server/athlete";
import { trendWeights } from "@/lib/analysis/projection";
import { mean, stdev } from "@/lib/analysis/stats";
import { addDays, formatDate, formatWeight, localDateKey, weightUnit, weightValue } from "@/lib/format";
import { Badge, Card, CardBody, CardHeader, EmptyState, PageHeader, Stat } from "@/components/ui";
import { TimeSeriesChart } from "@/components/charts/Charts";
import { BodyForm } from "./BodyForm";

export const metadata: Metadata = { title: "Weight & Recovery" };

type Row = typeof bodyMetrics.$inferSelect;

function baseline(rows: Row[], key: "restingHr" | "hrvMs" | "sleepHours", today: string) {
  const recent = rows.filter((r) => r[key] !== null && r.date > addDays(today, -7)).map((r) => r[key]!);
  const base = rows.filter((r) => r[key] !== null && r.date > addDays(today, -60) && r.date <= addDays(today, -7)).map((r) => r[key]!);
  const m7 = mean(recent);
  const m60 = mean(base);
  const sd = stdev(base);
  return { m7, m60, sd, n7: recent.length, n60: base.length };
}

export default async function BodyPage() {
  const user = await requireUser();
  const ctx = await getAthleteContext(user.id);
  const today = localDateKey(new Date(), ctx.tz);
  const rows = await db
    .select()
    .from(bodyMetrics)
    .where(and(eq(bodyMetrics.userId, user.id), gte(bodyMetrics.date, addDays(today, -365))))
    .orderBy(desc(bodyMetrics.date));
  const asc = [...rows].reverse();
  const trend = trendWeights(asc.filter((r) => r.weightKg).map((r) => ({ date: r.date, weight: r.weightKg! })));
  const latestTrend = trend.length ? trend[trend.length - 1] : null;
  const trend30 = trend.find((t) => t.date >= addDays(today, -30));
  const hrv = baseline(rows, "hrvMs", today);
  const rhr = baseline(rows, "restingHr", today);
  const sleep = baseline(rows, "sleepHours", today);

  // HRV status: 7-day mean relative to the 60-day baseline ± 1 SD (HRV4Training / Plews et al. style)
  let hrvStatus: { label: string; tone: "brand" | "warn" | "neutral" } | null = null;
  if (hrv.m7 !== null && hrv.m60 !== null && hrv.sd !== null && hrv.n7 >= 3 && hrv.n60 >= 14) {
    if (hrv.m7 < hrv.m60 - hrv.sd) hrvStatus = { label: "Below normal range", tone: "warn" };
    else if (hrv.m7 > hrv.m60 + hrv.sd) hrvStatus = { label: "Above normal range", tone: "neutral" };
    else hrvStatus = { label: "Within normal range", tone: "brand" };
  }
  let rhrFlag: string | null = null;
  if (rhr.m7 !== null && rhr.m60 !== null && rhr.n7 >= 3 && rhr.n60 >= 14 && rhr.m7 - rhr.m60 >= 5)
    rhrFlag = `Resting HR is ${(rhr.m7 - rhr.m60).toFixed(0)} bpm above your baseline — often a sign of fatigue, illness, heat or poor sleep.`;

  const chartData = asc.map((r) => ({
    x: Date.parse(`${r.date}T12:00:00Z`),
    rhr: r.restingHr,
    hrv: r.hrvMs,
    sleep: r.sleepHours,
  }));

  return (
    <div className="space-y-5">
      <PageHeader title="Weight & Recovery" subtitle="Log daily or import from Apple Health. Trends need a few weeks of entries." />
      <Card>
        <CardHeader title="Log today" subtitle="Saving a date that already has values updates only the fields you fill in" />
        <CardBody>
          <BodyForm today={today} units={ctx.units} />
        </CardBody>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <Stat
            label="Trend weight"
            value={latestTrend ? formatWeight(latestTrend.trend, ctx.units) : "–"}
            sub={latestTrend && trend30 ? `${latestTrend.trend - trend30.trend >= 0 ? "+" : ""}${weightValue(latestTrend.trend - trend30.trend, ctx.units).toFixed(1)} ${weightUnit(ctx.units)} in 30 days` : undefined}
          />
          {ctx.heightCm && latestTrend ? (
            <p className="mt-1 text-[11px] text-faint">BMI {(latestTrend.trend / (ctx.heightCm / 100) ** 2).toFixed(1)} (does not distinguish muscle from fat)</p>
          ) : null}
        </Card>
        <Card className="p-4">
          <Stat
            label="HRV (7-day avg)"
            value={hrv.m7 !== null ? `${hrv.m7.toFixed(0)} ms` : "–"}
            sub={hrv.m60 !== null && hrv.sd !== null ? `baseline ${hrv.m60.toFixed(0)} ± ${hrv.sd.toFixed(0)} ms` : "needs 2+ weeks of readings"}
          />
          {hrvStatus ? <Badge tone={hrvStatus.tone} className="mt-1">{hrvStatus.label}</Badge> : null}
        </Card>
        <Card className="p-4">
          <Stat
            label="Resting HR (7-day avg)"
            value={rhr.m7 !== null ? `${rhr.m7.toFixed(0)} bpm` : "–"}
            sub={rhr.m60 !== null ? `baseline ${rhr.m60.toFixed(0)} bpm` : undefined}
          />
        </Card>
        <Card className="p-4">
          <Stat label="Sleep (7-day avg)" value={sleep.m7 !== null ? `${sleep.m7.toFixed(1)} h` : "–"} sub={sleep.m60 !== null ? `baseline ${sleep.m60.toFixed(1)} h` : undefined} />
        </Card>
      </div>
      {rhrFlag ? <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{rhrFlag}</p> : null}

      {trend.length >= 2 ? (
        <Card>
          <CardHeader title="Weight" subtitle="Dots: weigh-ins · line: trend (10% exponential smoothing)" />
          <CardBody>
            <TimeSeriesChart
              data={trend.map((t) => ({ x: Date.parse(`${t.date}T12:00:00Z`), w: Math.round(weightValue(t.weight, ctx.units) * 10) / 10, tr: Math.round(weightValue(t.trend, ctx.units) * 10) / 10 }))}
              series={[
                { key: "w", label: "Weigh-in", color: "#9aa1ab", type: "scatter" },
                { key: "tr", label: "Trend", color: "#0a8575" },
              ]}
              yUnit={weightUnit(ctx.units)}
            />
          </CardBody>
        </Card>
      ) : null}
      {chartData.some((d) => d.rhr || d.hrv) ? (
        <Card>
          <CardHeader title="Recovery markers" />
          <CardBody>
            <TimeSeriesChart
              data={chartData}
              series={[
                { key: "hrv", label: "HRV (ms)", color: "#0fa690" },
                { key: "rhr", label: "Resting HR (bpm)", color: "#e0483e", yAxis: "right" },
              ]}
              yFormat="int"
              rightFormat="int"
            />
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader title="Entries" />
        {rows.length ? (
          <div className="max-h-[32rem] overflow-auto">
            <table className="tabular w-full min-w-[640px] text-sm">
              <thead className="sticky top-0 bg-white text-left text-xs text-muted">
                <tr className="border-b border-line">
                  <th className="px-4 py-2 font-medium">Date</th>
                  <th className="px-2 py-2 font-medium">Weight</th>
                  <th className="px-2 py-2 font-medium">Body fat</th>
                  <th className="px-2 py-2 font-medium">Resting HR</th>
                  <th className="px-2 py-2 font-medium">HRV</th>
                  <th className="px-2 py-2 font-medium">Sleep</th>
                  <th className="px-2 py-2 font-medium">Calories in</th>
                  <th className="px-2 py-2 font-medium">VO2max (device)</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-line/60">
                    <td className="px-4 py-1.5">{formatDate(`${r.date}T12:00:00Z`, "UTC", "short")}</td>
                    <td className="px-2 py-1.5">{r.weightKg ? formatWeight(r.weightKg, ctx.units) : "–"}</td>
                    <td className="px-2 py-1.5 text-muted">{r.bodyFatPct ? `${r.bodyFatPct.toFixed(1)}%` : "–"}</td>
                    <td className="px-2 py-1.5 text-muted">{r.restingHr ? Math.round(r.restingHr) : "–"}</td>
                    <td className="px-2 py-1.5 text-muted">{r.hrvMs ? Math.round(r.hrvMs) : "–"}</td>
                    <td className="px-2 py-1.5 text-muted">{r.sleepHours ? `${r.sleepHours.toFixed(1)} h` : "–"}</td>
                    <td className="px-2 py-1.5 text-muted">{r.caloriesIn ? Math.round(r.caloriesIn) : "–"}</td>
                    <td className="px-2 py-1.5 text-muted">{r.vo2maxReported ?? "–"}</td>
                    <td className="px-2 py-1.5 text-right">
                      <form action={deleteBodyMetric}>
                        <input type="hidden" name="id" value={r.id} />
                        <button className="rounded p-1 text-faint hover:text-red-600" aria-label="Delete entry">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="No entries yet">Log your weight above or import your Apple Health export.</EmptyState>
        )}
      </Card>
    </div>
  );
}
