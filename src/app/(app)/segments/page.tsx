import Link from "next/link";
import type { Metadata } from "next";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { segmentEfforts, segments } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/dal";
import { getAthleteContext } from "@/lib/server/athlete";
import { formatDate, formatDistance, formatDuration, formatElevation } from "@/lib/format";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { RouteSvg } from "@/components/map/RouteSvg";

export const metadata: Metadata = { title: "Segments" };

export default async function SegmentsPage() {
  const user = await requireUser();
  const ctx = await getAthleteContext(user.id);
  const rows = await db
    .select({
      s: segments,
      n: sql<number>`count(${segmentEfforts.id})`,
      best: sql<number | null>`min(${segmentEfforts.elapsedS})`,
      last: sql<Date | null>`max(${segmentEfforts.achievedAt})`,
    })
    .from(segments)
    .leftJoin(segmentEfforts, eq(segmentEfforts.segmentId, segments.id))
    .where(eq(segments.userId, user.id))
    .groupBy(segments.id)
    .orderBy(segments.name);
  return (
    <div>
      <PageHeader
        title="Segments"
        subtitle="Your own timed sections: hills, loops, sprints. Create one from any activity page; every activity that covers it is timed automatically."
      />
      {rows.length ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map(({ s, n, best, last }) => (
            <Link key={s.id} href={`/segments/${s.id}`} className="overflow-hidden rounded-lg border border-line bg-white hover:border-brand-300">
              <RouteSvg polyline={s.polyline} className="h-32 w-full" stroke="#d99a1c" />
              <div className="p-3">
                <p className="truncate font-semibold">{s.name}</p>
                <p className="text-xs text-muted">
                  {formatDistance(s.distanceM, ctx.units)}
                  {s.elevationGainM ? ` · ${formatElevation(s.elevationGainM, ctx.units)} gain` : ""} · {s.sportFamily}
                </p>
                <p className="tabular mt-1 text-sm">
                  {Number(n)} efforts{best ? ` · PR ${formatDuration(Number(best))}` : ""}
                  {last ? <span className="text-xs text-muted"> · last {formatDate(new Date(last), ctx.tz, "short")}</span> : null}
                </p>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <Card>
          <EmptyState title="No segments yet">
            Open an activity with GPS, expand “Create a segment from this activity”, pick the start and end, and save it.
          </EmptyState>
        </Card>
      )}
    </div>
  );
}
