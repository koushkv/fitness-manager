"use client";

import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";
import type * as L from "leaflet";

export const BASEMAPS = {
  map: {
    label: "Map",
    url: "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png",
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
    maxZoom: 20,
  },
  topo: {
    label: "Terrain",
    url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",
    attribution:
      'Map data: &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, SRTM | Style: &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)',
    maxZoom: 17,
  },
  satellite: {
    label: "Satellite",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: "Tiles &copy; Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community",
    maxZoom: 19,
  },
  dark: {
    label: "Dark",
    url: "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png",
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
    maxZoom: 20,
  },
} as const;

export type BasemapKey = keyof typeof BASEMAPS;

export function addBasemaps(Lm: typeof L, map: L.Map, initial: BasemapKey = "map") {
  const layers: Record<string, L.TileLayer> = {};
  for (const [k, b] of Object.entries(BASEMAPS)) {
    layers[b.label] = Lm.tileLayer(b.url, { attribution: b.attribution, maxZoom: b.maxZoom, detectRetina: true });
  }
  layers[BASEMAPS[initial].label].addTo(map);
  Lm.control.layers(layers, undefined, { position: "topright" }).addTo(map);
  return layers;
}

interface Props {
  route: [number, number][];
  /** marker position (hover / replay) */
  marker?: [number, number] | null;
  /** highlighted sub-route */
  highlight?: [number, number][] | null;
  className?: string;
  interactive?: boolean;
  color?: string;
}

/** Route map with start/finish markers, a moving marker and an optional highlighted section. */
export function RouteMap({ route, marker, highlight, className = "h-80", interactive = true, color = "#0a8575" }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const LRef = useRef<typeof L | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const hlRef = useRef<L.Polyline | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const Lm = (await import("leaflet")).default;
      if (cancelled || !el.current || mapRef.current) return;
      LRef.current = Lm;
      const map = Lm.map(el.current, {
        zoomControl: interactive,
        scrollWheelZoom: false,
        dragging: interactive,
        attributionControl: true,
        preferCanvas: true,
      });
      mapRef.current = map;
      if (interactive) addBasemaps(Lm, map);
      else
        Lm.tileLayer(BASEMAPS.map.url, { attribution: BASEMAPS.map.attribution, maxZoom: 19 }).addTo(map);
      const line = Lm.polyline(route, { color, weight: 4, opacity: 0.9 }).addTo(map);
      map.fitBounds(line.getBounds(), { padding: [20, 20] });
      if (route.length) {
        Lm.circleMarker(route[0], { radius: 6, color: "#fff", weight: 2, fillColor: "#16a34a", fillOpacity: 1 })
          .bindTooltip("Start")
          .addTo(map);
        Lm.circleMarker(route[route.length - 1], {
          radius: 6,
          color: "#fff",
          weight: 2,
          fillColor: "#dc2626",
          fillOpacity: 1,
        })
          .bindTooltip("Finish")
          .addTo(map);
      }
    })();
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      markerRef.current = null;
      hlRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- map is created once per route
  }, [route]);

  useEffect(() => {
    const Lm = LRef.current;
    const map = mapRef.current;
    if (!Lm || !map) return;
    if (!marker) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }
    if (!markerRef.current) {
      markerRef.current = Lm.circleMarker(marker, {
        radius: 7,
        color: "#fff",
        weight: 3,
        fillColor: "#1d2025",
        fillOpacity: 1,
      }).addTo(map);
    } else markerRef.current.setLatLng(marker);
  }, [marker]);

  useEffect(() => {
    const Lm = LRef.current;
    const map = mapRef.current;
    if (!Lm || !map) return;
    hlRef.current?.remove();
    hlRef.current = null;
    if (highlight && highlight.length > 1) {
      hlRef.current = Lm.polyline(highlight, { color: "#f59e0b", weight: 6, opacity: 0.95 }).addTo(map);
    }
  }, [highlight]);

  return <div ref={el} className={`${className} w-full overflow-hidden rounded-lg bg-canvas`} />;
}
