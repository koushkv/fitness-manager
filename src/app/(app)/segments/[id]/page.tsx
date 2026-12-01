import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { activities, segmentEfforts, segments } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/dal";
import { deleteSegment, rescanSegment } from "@/lib/actions/segments";
import { getAthleteContext } from "@/lib/server/athlete";
import { decodePolyline } from "@/lib/analysis/geo";
import { formatDate, formatDistance, formatDuration, formatElevation, formatPace, formatSpeed } from "@/lib/format";
import { Badge, Button, Card, CardBody, CardHeader, PageHeader, Stat } from "@/components/ui";
import { RouteMapClient } from "@/components/map/HeatmapClient";
import { TimeSeriesChart } from "@/components/charts/Charts";

export const metadata: Metadata = { title: "Segment" };

export default async function SegmentPage({ params }: PageProps<"/segments/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = await getAthleteContext(user.id);
  const seg = (await db.select().from(segments).where(and(eq(segments.id, id), eq(segments.userId, user.id))).limit(1))[0];
  if (!seg) notFound();
  const efforts = await db
    .select({
      id: segmentEfforts.id,
      elapsedS: segmentEfforts.elapsedS,
      avgHr: segmentEfforts.avgHr,
      avgPower: segmentEfforts.avgPower,
      achievedAt: segmentEfforts.achievedAt,
      activityId: segmentEfforts.activityId,
      name: activities.name,
    })
    .from(segmentEfforts)
    .innerJoin(activities, eq(activities.id, segmentEfforts.activityId))
    .where(eq(segmentEfforts.segmentId, seg.id))
    .orderBy(asc(segmentEfforts.elapsedS));
  const pace = seg.sportFamily === "run" || seg.sportFamily === "foot";
  const fmtSpeed = (s: number) => (pace ? formatPace(seg.distanceM / s, ctx.units) : formatSpeed(seg.distanceM / s, ctx.units));
  const chrono = [...efforts].sort((a, b) => a.achievedAt.getTime() - b.achievedAt.getTime());
  const route = decodePolyline(seg.polyline);
  const grade = seg.elevationGainM ? (seg.elevationGainM / seg.distanceM) * 100 : null;
  return (
    <div className="space-y-5">
      <PageHeader
        title={seg.name}
        subtitle={`${formatDistance(seg.distanceM, ctx.units)}${seg.elevationGainM ? ` · ${formatElevation(seg.elevationGainM, ctx.units)} gain` : ""}${grade ? ` · avg ${grade.toFixed(1)}% climb` : ""}`}
        actions={
          <div className="flex gap-2">
            <form action={rescanSegment}>
              <input type="hidden" name="id" value={seg.id} />
              <Button variant="secondary" size="sm" type="submit">
                Rescan activities
              </Button>
            </form>
            <form action={deleteSegment}>
              <input type="hidden" name="id" value={seg.id} />
              <Button variant="danger" size="sm" type="submit">
                Delete
              </Button>
            </form>
          </div>
        }
      />
      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <RouteMapClient route={route} className="h-80" color="#d99a1c" />
        <Card className="grid grid-cols-2 content-start gap-4 p-4">
          <Stat label="Efforts" value={efforts.length} />
          <Stat label="Personal record" value={efforts[0] ? formatDuration(efforts[0].elapsedS) : "–"} sub={efforts[0] ? fmtSpeed(efforts[0].elapsedS) : undefined} />
          <Stat label="Median" value={efforts.length ? formatDuration(efforts[Math.floor(efforts.length / 2)].elapsedS) : "–"} />
          <Stat label="Most recent" value={chrono.length ? formatDuration(chrono[chrono.length - 1].elapsedS) : "–"} sub={chrono.length ? formatDate(chrono[chrono.length - 1].achievedAt, ctx.tz, "short") : undefined} />
        </Card>
      </div>
      {chrono.length >= 2 ? (
        <Card>
          <CardHeader title="Efforts over time" />
          <CardBody>
            <TimeSeriesChart
              height={220}
              yFormat="duration"
              reversed={pace}
              data={chrono.map((e) => ({ x: e.achievedAt.getTime(), t: e.elapsedS, hr: e.avgHr }))}
              series={[
                { key: "t", label: "Time", color: "#d99a1c" },
                { key: "hr", label: "Avg HR", color: "#e0483e", yAxis: "right", type: "scatter" },
              ]}
              rightFormat="int"
              rightUnit="bpm"
            />
          </CardBody>
        </Card>
      ) : null}
      <Card>
        <CardHeader title="Your leaderboard" />
        <table className="tabular w-full text-sm">
          <thead className="bg-canvas text-left text-xs text-muted">
            <tr>
              <th className="px-4 py-2 font-medium">Rank</th>
              <th className="px-2 py-2 font-medium">Date</th>
              <th className="px-2 py-2 font-medium">Time</th>
              <th className="px-2 py-2 font-medium">{pace ? "Pace" : "Speed"}</th>
              <th className="px-2 py-2 font-medium">HR</th>
              <th className="px-2 py-2 font-medium">Power</th>
              <th className="px-4 py-2 font-medium">Activity</th>
            </tr>
          </thead>
          <tbody>
            {efforts.map((e, i) => (
              <tr key={e.id} className="border-t border-line">
                <td className="px-4 py-2">{i === 0 ? <Badge tone="gold">PR</Badge> : i + 1}</td>
                <td className="px-2 py-2 text-muted">{formatDate(e.achievedAt, ctx.tz, "short")}</td>
                <td className="px-2 py-2 font-semibold">{formatDuration(e.elapsedS)}</td>
                <td className="px-2 py-2 text-muted">{fmtSpeed(e.elapsedS)}</td>
                <td className="px-2 py-2 text-muted">{e.avgHr ? Math.round(e.avgHr) : "–"}</td>
                <td className="px-2 py-2 text-muted">{e.avgPower ? `${Math.round(e.avgPower)} W` : "–"}</td>
                <td className="max-w-[16rem] truncate px-4 py-2">
                  <Link href={`/activities/${e.activityId}`} className="hover:text-brand-700">
                    {e.name}
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
