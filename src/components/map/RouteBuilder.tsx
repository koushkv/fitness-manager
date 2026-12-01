"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import type * as L from "leaflet";
import { Undo2, Trash } from "lucide-react";
import { haversine } from "@/lib/analysis/geo";
import { saveRoute } from "@/lib/actions/routes";
import type { FormState } from "@/lib/actions/activities";
import { Button, FormMessage, Input, Select } from "@/components/ui";
import { distanceUnit, distanceValue, type Units } from "@/lib/format";
import { addBasemaps } from "./RouteMap";

/** Click the map to drop waypoints; the route connects them in order. */
export function RouteBuilder({ center, units, heat }: { center: [number, number] | null; units: Units; heat: string[] }) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const lineRef = useRef<L.Polyline | null>(null);
  const LRef = useRef<typeof L | null>(null);
  const [pts, setPts] = useState<[number, number][]>([]);
  const [state, action, pending] = useActionState<FormState, FormData>(saveRoute, undefined);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const Lm = (await import("leaflet")).default;
      const { decodePolyline } = await import("@/lib/analysis/geo");
      if (cancelled || !el.current || mapRef.current) return;
      LRef.current = Lm;
      const map = Lm.map(el.current, { preferCanvas: true });
      mapRef.current = map;
      addBasemaps(Lm, map);
      // your previous routes as a faint guide
      const renderer = Lm.canvas();
      for (const p of heat) Lm.polyline(decodePolyline(p), { color: "#0a8575", weight: 2, opacity: 0.25, renderer, interactive: false }).addTo(map);
      if (center) map.setView(center, 14);
      else map.setView([20, 0], 2);
      lineRef.current = Lm.polyline([], { color: "#e0483e", weight: 4 }).addTo(map);
      map.on("click", (e: L.LeafletMouseEvent) => setPts((p) => [...p, [Math.round(e.latlng.lat * 1e6) / 1e6, Math.round(e.latlng.lng * 1e6) / 1e6]]));
    })();
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- map initialised once
  }, []);

  useEffect(() => {
    lineRef.current?.setLatLngs(pts);
  }, [pts]);

  let dist = 0;
  for (let i = 1; i < pts.length; i++) dist += haversine(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);

  return (
    <div className="space-y-3">
      <div ref={el} className="h-[60vh] min-h-[400px] w-full cursor-crosshair overflow-hidden rounded-lg bg-canvas" />
      <form action={action} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="waypoints" value={JSON.stringify(pts)} />
        <span className="tabular min-w-32 text-sm font-semibold">
          {distanceValue(dist, units).toFixed(2)} {distanceUnit(units)} · {pts.length} points
        </span>
        <Button type="button" variant="secondary" size="sm" onClick={() => setPts((p) => p.slice(0, -1))} disabled={!pts.length}>
          <Undo2 className="h-4 w-4" /> Undo
        </Button>
        <Button type="button" variant="secondary" size="sm" onClick={() => setPts([])} disabled={!pts.length}>
          <Trash className="h-4 w-4" /> Clear
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={pts.length < 2}
          onClick={() => setPts((p) => [...p, p[0]])}
        >
          Close loop
        </Button>
        <Input name="name" required placeholder="Route name" className="h-8 w-48 py-1" maxLength={120} />
        <Select name="sport" defaultValue="run" className="h-8 w-auto py-0.5">
          <option value="run">Run</option>
          <option value="ride">Ride</option>
          <option value="walk">Walk</option>
          <option value="hike">Hike</option>
        </Select>
        <Button type="submit" size="sm" disabled={pending || pts.length < 2}>
          Save route
        </Button>
        <FormMessage state={state} />
      </form>
      <p className="text-xs text-muted">
        Click to add waypoints; segments are straight lines, so place points at turns. Your past activities are shown faintly to help you
        follow real paths. Saved routes can be exported as GPX to your watch.
      </p>
    </div>
  );
}
