"use client";

import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";
import type * as L from "leaflet";
import { decodePolyline } from "@/lib/analysis/geo";
import { addBasemaps } from "./RouteMap";

/** All of your routes drawn as translucent lines: frequently used paths glow brighter. */
export function HeatmapMap({ polylines, color = "#ff6a3d" }: { polylines: string[]; color?: string }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let map: L.Map | null = null;
    let cancelled = false;
    (async () => {
      const Lm = (await import("leaflet")).default;
      if (cancelled || !el.current) return;
      map = Lm.map(el.current, { preferCanvas: true, scrollWheelZoom: true });
      addBasemaps(Lm, map, "dark");
      const renderer = Lm.canvas({ padding: 0.5 });
      const group = Lm.featureGroup();
      const opacity = Math.max(0.12, Math.min(0.6, 6 / Math.sqrt(polylines.length + 1)));
      for (const p of polylines) {
        const pts = decodePolyline(p);
        if (pts.length > 1) Lm.polyline(pts, { color, weight: 2, opacity, renderer, interactive: false }).addTo(group);
      }
      group.addTo(map);
      if (polylines.length) map.fitBounds(group.getBounds(), { padding: [20, 20] });
      else map.setView([20, 0], 2);
    })();
    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [polylines, color]);
  return <div ref={el} className="h-[calc(100vh-14rem)] min-h-[420px] w-full overflow-hidden rounded-lg bg-[#1d2025]" />;
}
