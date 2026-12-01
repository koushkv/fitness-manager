import type { Metadata } from "next";
import { and, eq, gte, inArray, isNotNull, lt, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { activities } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/dal";
import { SPORT_GROUPS, sportsInGroup } from "@/lib/analysis/sports";
import { PageHeader, Select } from "@/components/ui";
import { HeatmapClient } from "@/components/map/HeatmapClient";

export const metadata: Metadata = { title: "Personal Heatmap" };

export default async function HeatmapPage({ searchParams }: PageProps<"/heatmap">) {
  const user = await requireUser();
  const sp = await searchParams;
  const group = typeof sp.sport === "string" ? sp.sport : "all";
  const year = typeof sp.year === "string" && /^\d{4}$/.test(sp.year) ? Number(sp.year) : null;
  const where: SQL[] = [eq(activities.userId, user.id), isNotNull(activities.polyline)];
  const sports = sportsInGroup(group);
  if (sports) where.push(inArray(activities.sport, sports));
  if (year) {
    where.push(gte(activities.startTime, new Date(Date.UTC(year, 0, 1))));
    where.push(lt(activities.startTime, new Date(Date.UTC(year + 1, 0, 1))));
  }
  const [rows, years] = await Promise.all([
    db.select({ p: activities.polyline }).from(activities).where(and(...where)),
    db.selectDistinct({ t: activities.startTime }).from(activities).where(and(eq(activities.userId, user.id), isNotNull(activities.polyline))),
  ]);
  const yearList = [...new Set(years.map((y) => y.t.getUTCFullYear()))].sort((a, b) => b - a);
  const color = group === "ride" ? "#4fb3ff" : group === "foot" ? "#ffd166" : "#ff6a3d";
  return (
    <div>
      <PageHeader
        title="Personal Heatmap"
        subtitle={`${rows.length} activities with GPS. The more often you've covered a path, the brighter it glows.`}
        actions={
          <form className="flex gap-2" action="/heatmap">
            <Select name="sport" defaultValue={group} className="h-9 w-auto py-1">
              <option value="all">All sports</option>
              {SPORT_GROUPS.filter((g) => g.key !== "strength").map((g) => (
                <option key={g.key} value={g.key}>
                  {g.label}
                </option>
              ))}
            </Select>
            <Select name="year" defaultValue={year ? String(year) : ""} className="h-9 w-auto py-1">
              <option value="">All years</option>
              {yearList.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
            <button type="submit" className="h-9 rounded-md border border-line bg-white px-3 text-sm font-medium hover:bg-canvas">
              Apply
            </button>
          </form>
        }
      />
      <HeatmapClient polylines={rows.map((r) => r.p!)} color={color} />
    </div>
  );
}
