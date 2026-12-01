import type { Metadata } from "next";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { activities, gear } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/dal";
import { deleteGear, toggleRetireGear } from "@/lib/actions/gear";
import { getAthleteContext } from "@/lib/server/athlete";
import { formatDate, formatDistance, formatDuration } from "@/lib/format";
import { Badge, Card, CardBody, CardHeader, EmptyState, PageHeader, ProgressBar } from "@/components/ui";
import { GearForm } from "./GearForm";

export const metadata: Metadata = { title: "Gear" };

export default async function GearPage() {
  const user = await requireUser();
  const ctx = await getAthleteContext(user.id);
  const rows = await db
    .select({
      g: gear,
      dist: sql<number>`coalesce(sum(${activities.distanceM}), 0)`,
      time: sql<number>`coalesce(sum(${activities.movingS}), 0)`,
      n: sql<number>`count(${activities.id})`,
      last: sql<Date | null>`max(${activities.startTime})`,
    })
    .from(gear)
    .leftJoin(activities, eq(activities.gearId, gear.id))
    .where(eq(gear.userId, user.id))
    .groupBy(gear.id)
    .orderBy(gear.retired, gear.name);
  return (
    <div className="space-y-5">
      <PageHeader title="Gear" subtitle="Distance is summed from every activity assigned to each item, plus the starting distance." />
      <Card>
        <CardHeader title="Add gear" subtitle="New activities of the chosen sport are assigned to the default item automatically" />
        <CardBody>
          <GearForm units={ctx.units} />
        </CardBody>
      </Card>
      {rows.length ? (
        <div className="grid gap-4 md:grid-cols-2">
          {rows.map(({ g, dist, time, n, last }) => {
            const total = g.initialDistanceM + Number(dist);
            const due = g.retireAtM && total >= g.retireAtM;
            return (
              <Card key={g.id} className={g.retired ? "opacity-70" : ""}>
                <CardBody>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold">{g.name}</p>
                      <p className="text-xs text-muted">
                        {[g.brand, g.model].filter(Boolean).join(" ") || g.kind}
                        {g.isDefaultFor ? ` · default for ${g.isDefaultFor === "foot" ? "walks & hikes" : `${g.isDefaultFor}s`}` : ""}
                      </p>
                    </div>
                    <div className="flex gap-1">
                      {g.retired ? <Badge>Retired</Badge> : null}
                      {due && !g.retired ? <Badge tone="warn">Replacement due</Badge> : null}
                    </div>
                  </div>
                  <p className="tabular mt-3 text-2xl font-semibold">{formatDistance(total, ctx.units, 0)}</p>
                  <p className="text-xs text-muted">
                    {Number(n)} activities · {formatDuration(Number(time), { compact: true })}
                    {last ? ` · last used ${formatDate(new Date(last), ctx.tz, "short")}` : ""}
                  </p>
                  {g.retireAtM ? (
                    <div className="mt-2">
                      <ProgressBar value={total} max={g.retireAtM} />
                      <p className="mt-0.5 text-[11px] text-faint">Reminder at {formatDistance(g.retireAtM, ctx.units, 0)}</p>
                    </div>
                  ) : null}
                  <div className="mt-3 flex gap-3 text-xs">
                    <form action={toggleRetireGear}>
                      <input type="hidden" name="id" value={g.id} />
                      <button className="font-medium text-brand-700 hover:underline">{g.retired ? "Un-retire" : "Retire"}</button>
                    </form>
                    <form action={deleteGear}>
                      <input type="hidden" name="id" value={g.id} />
                      <button className="font-medium text-red-700 hover:underline">Delete</button>
                    </form>
                  </div>
                </CardBody>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card>
          <EmptyState title="No gear yet">Add your shoes and bikes to track their mileage and get a reminder when it&apos;s time to replace them.</EmptyState>
        </Card>
      )}
    </div>
  );
}
