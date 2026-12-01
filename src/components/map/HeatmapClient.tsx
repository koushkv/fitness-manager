"use client";

import dynamic from "next/dynamic";

export const HeatmapClient = dynamic(() => import("./HeatmapMap").then((m) => m.HeatmapMap), {
  ssr: false,
  loading: () => <div className="h-[60vh] w-full animate-pulse rounded-lg bg-canvas" />,
});

export const RouteBuilderClient = dynamic(() => import("./RouteBuilder").then((m) => m.RouteBuilder), {
  ssr: false,
  loading: () => <div className="h-[60vh] w-full animate-pulse rounded-lg bg-canvas" />,
});

export const RouteMapClient = dynamic(() => import("./RouteMap").then((m) => m.RouteMap), {
  ssr: false,
  loading: () => <div className="h-72 w-full animate-pulse rounded-lg bg-canvas" />,
});
