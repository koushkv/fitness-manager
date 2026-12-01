import Link from "next/link";
import { RouteSvg } from "@/components/map/RouteSvg";
import { SportIcon } from "./SportIcon";
import { Badge } from "@/components/ui";
import { usesPace, sportLabel, type Sport } from "@/lib/analysis/sports";
import { formatDateTime, formatDistance, formatDuration, formatElevation, formatNumber, formatPace, formatSpeed, type Units } from "@/lib/format";
import type { LightActivity } from "@/lib/server/queries";

export function ActivityCard({
  a,
  units,
  tz,
  load,
  prs,
}: {
  a: LightActivity;
  units: Units;
  tz: string;
  load: number | null;
  prs: number;
}) {
  const pace = usesPace(a.sport as Sport);
  const stats: { label: string; value: string }[] = [];
  if (a.distanceM > 0) stats.push({ label: "Distance", value: formatDistance(a.distanceM, units) });
  if (a.distanceM > 0 && a.avgSpeed) stats.push({ label: pace ? "Pace" : "Speed", value: pace ? formatPace(a.avgSpeed, units) : formatSpeed(a.avgSpeed, units) });
  stats.push({ label: "Time", value: formatDuration(a.movingS) });
  if (a.elevationGainM && a.distanceM > 0) stats.push({ label: "Elev", value: formatElevation(a.elevationGainM, units) });
  else if (a.avgHr) stats.push({ label: "Avg HR", value: `${Math.round(a.avgHr)} bpm` });
  return (
    <article className="overflow-hidden rounded-lg border border-line bg-white">
      <div className="flex items-start gap-3 px-4 pt-4">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700">
          <SportIcon sport={a.sport} className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted">
            {formatDateTime(a.startTime, tz)} · {sportLabel(a.sport)}
          </p>
          <Link href={`/activities/${a.id}`} className="block truncate text-lg font-bold text-ink hover:text-brand-700">
            {a.name}
          </Link>
        </div>
        <div className="flex shrink-0 gap-1">
          {prs > 0 ? <Badge tone="gold">{prs} PR</Badge> : null}
          {load !== null ? <Badge title="Training load">Load {formatNumber(load)}</Badge> : null}
        </div>
      </div>
      <div className="tabular grid grid-cols-4 gap-2 px-4 py-3">
        {stats.slice(0, 4).map((s) => (
          <div key={s.label} className="min-w-0">
            <div className="text-[11px] text-muted">{s.label}</div>
            <div className="truncate text-[15px] font-semibold">{s.value}</div>
          </div>
        ))}
      </div>
      {a.polyline ? (
        <Link href={`/activities/${a.id}`} className="block border-t border-line">
          <RouteSvg polyline={a.polyline} className="h-44 w-full" />
        </Link>
      ) : null}
    </article>
  );
}
