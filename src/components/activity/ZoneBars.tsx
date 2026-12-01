import type { Zone } from "@/lib/analysis/hr";
import { formatDuration } from "@/lib/format";

const ZONE_COLORS = ["#a7b4c2", "#4f9ae8", "#3fb37f", "#f0a02b", "#e0483e", "#b3261e", "#7a1a14"];

export function ZoneBars({
  zones,
  seconds,
  formatRange,
}: {
  zones: Zone[];
  seconds: number[];
  formatRange: (z: Zone) => string;
}) {
  const total = seconds.reduce((a, b) => a + b, 0);
  if (total <= 0) return <p className="text-sm text-muted">No data in zones.</p>;
  return (
    <div className="space-y-1.5">
      {zones.map((z, i) => {
        const pct = (seconds[i] / total) * 100;
        return (
          <div key={z.index} className="grid grid-cols-[5.5rem_1fr_4.5rem] items-center gap-2 text-xs sm:grid-cols-[10rem_1fr_6rem]">
            <div className="min-w-0">
              <div className="font-semibold text-ink">
                Z{z.index} <span className="hidden font-normal text-muted sm:inline">{z.name}</span>
              </div>
              <div className="tabular truncate text-[11px] text-faint">{formatRange(z)}</div>
            </div>
            <div className="h-4 rounded bg-canvas">
              <div className="h-4 rounded" style={{ width: `${pct}%`, background: ZONE_COLORS[i] ?? "#999" }} />
            </div>
            <div className="tabular text-right">
              <span className="font-medium text-ink">{pct.toFixed(0)}%</span>{" "}
              <span className="text-muted">{formatDuration(seconds[i], { compact: true })}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
