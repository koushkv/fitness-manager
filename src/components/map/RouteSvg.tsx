import { decodePolyline } from "@/lib/analysis/geo";

/** Lightweight route preview (no map tiles) for lists and cards. */
export function RouteSvg({
  polyline,
  className = "h-24 w-full",
  stroke = "#0a8575",
}: {
  polyline: string | null;
  className?: string;
  stroke?: string;
}) {
  if (!polyline) return null;
  const pts = decodePolyline(polyline);
  if (pts.length < 2) return null;
  const lat0 = (pts.reduce((a, p) => a + p[0], 0) / pts.length) * (Math.PI / 180);
  const xy = pts.map(([la, ln]) => [ln * Math.cos(lat0), -la]);
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const [x, y] of xy) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const W = 300,
    H = 160,
    pad = 10;
  const w = maxX - minX || 1e-9;
  const h = maxY - minY || 1e-9;
  const scale = Math.min((W - 2 * pad) / w, (H - 2 * pad) / h);
  const ox = (W - w * scale) / 2;
  const oy = (H - h * scale) / 2;
  const step = Math.max(1, Math.floor(xy.length / 400));
  const d = xy
    .filter((_, i) => i % step === 0 || i === xy.length - 1)
    .map(([x, y], i) => `${i ? "L" : "M"}${((x - minX) * scale + ox).toFixed(1)},${((y - minY) * scale + oy).toFixed(1)}`)
    .join("");
  const [sx, sy] = [(xy[0][0] - minX) * scale + ox, (xy[0][1] - minY) * scale + oy];
  const last = xy[xy.length - 1];
  const [ex, ey] = [(last[0] - minX) * scale + ox, (last[1] - minY) * scale + oy];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={`${className} bg-[#eef3f2]`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <path d={d} fill="none" stroke={stroke} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={sx} cy={sy} r={4} fill="#16a34a" stroke="#fff" strokeWidth={1.5} />
      <circle cx={ex} cy={ey} r={4} fill="#dc2626" stroke="#fff" strokeWidth={1.5} />
    </svg>
  );
}
