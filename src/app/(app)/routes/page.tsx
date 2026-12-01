import type { Metadata } from "next";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { activities, routes } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/dal";
import { deleteRoute } from "@/lib/actions/routes";
import { getAthleteContext } from "@/lib/server/athlete";
import { formatDate, formatDistance } from "@/lib/format";
import { Card, CardBody, CardHeader, PageHeader } from "@/components/ui";
import { RouteBuilderClient } from "@/components/map/HeatmapClient";
import { RouteSvg } from "@/components/map/RouteSvg";

export const metadata: Metadata = { title: "Routes" };

export default async function RoutesPage() {
  const user = await requireUser();
  const ctx = await getAthleteContext(user.id);
  const [saved, recent] = await Promise.all([
    db.select().from(routes).where(eq(routes.userId, user.id)).orderBy(desc(routes.createdAt)),
    db
      .select({ lat: activities.startLat, lng: activities.startLng, p: activities.polyline })
      .from(activities)
      .where(and(eq(activities.userId, user.id), isNotNull(activities.polyline)))
      .orderBy(desc(activities.startTime))
      .limit(150),
  ]);
  const center: [number, number] | null = recent[0]?.lat && recent[0]?.lng ? [recent[0].lat, recent[0].lng] : null;
  return (
    <div className="space-y-5">
      <PageHeader title="Routes" subtitle="Plan a route on the map and export it as GPX to follow on your watch." />
      <Card>
        <CardBody>
          <RouteBuilderClient center={center} units={ctx.units} heat={recent.map((r) => r.p!).filter(Boolean)} />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Saved routes" />
        {saved.length ? (
          <div className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
            {saved.map((r) => (
              <div key={r.id} className="overflow-hidden rounded-lg border border-line">
                <RouteSvg polyline={r.polyline} className="h-32 w-full" stroke="#e0483e" />
                <div className="flex items-center justify-between gap-2 p-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{r.name}</p>
                    <p className="text-xs text-muted">
                      {formatDistance(r.distanceM, ctx.units)} · {r.sport} · {formatDate(r.createdAt, ctx.tz, "short")}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-3 text-xs">
                    <a href={`/api/routes/${r.id}/gpx`} className="font-medium text-brand-700 hover:underline">
                      GPX
                    </a>
                    <form action={deleteRoute}>
                      <input type="hidden" name="id" value={r.id} />
                      <button className="font-medium text-red-700 hover:underline">Delete</button>
                    </form>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <CardBody>
            <p className="text-sm text-muted">No saved routes yet.</p>
          </CardBody>
        )}
      </Card>
    </div>
  );
}
