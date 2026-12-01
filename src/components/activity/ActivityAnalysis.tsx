"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Pause, Play, RotateCcw } from "lucide-react";
import type { ChartData } from "@/lib/analysis/chartData";
import {
  distanceUnit,
  distanceValue,
  elevationUnit,
  elevationValue,
  formatDuration,
  formatPace,
  paceSeconds,
  speedUnit,
  speedValue,
  type Units,
} from "@/lib/format";

const RouteMap = dynamic(() => import("@/components/map/RouteMap").then((m) => m.RouteMap), {
  ssr: false,
  loading: () => <div className="h-80 w-full animate-pulse rounded-lg bg-canvas" />,
});

type Metric = "pace" | "gap" | "speed" | "hr" | "alt" | "cad" | "pwr" | "temp" | "grade";

interface Props {
  data: ChartData;
  units: Units;
  usesPace: boolean;
  /** running cadence is stored per leg (strides/min) – display ×2 as steps/min */
  cadenceMultiplier: number;
  highlightRange?: [number, number] | null; // seconds
}

const COLORS: Record<Metric, string> = {
  pace: "#2f6fe4",
  gap: "#6b8fd6",
  speed: "#2f6fe4",
  hr: "#e0483e",
  alt: "#8f99a6",
  cad: "#d9468f",
  pwr: "#8a4fd8",
  temp: "#d99a1c",
  grade: "#0fa690",
};

export function ActivityAnalysis({ data, units, usesPace, cadenceMultiplier, highlightRange }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const [xMode, setXMode] = useState<"distance" | "time">(data.d ? "distance" : "time");
  const [playing, setPlaying] = useState(false);
  const [replayIdx, setReplayIdx] = useState<number | null>(null);
  const [speed, setSpeed] = useState(60);
  const raf = useRef<number | null>(null);

  const rows = useMemo(() => {
    return data.t.map((t, i) => {
      const spd = data.spd?.[i] ?? null;
      const gap = data.gap?.[i] ?? null;
      const minSpeed = 0.5;
      const pace = usesPace && spd !== null && spd > minSpeed ? paceSeconds(spd, units) : null;
      const gapPace = usesPace && gap !== null && gap > minSpeed ? paceSeconds(gap, units) : null;
      return {
        i,
        t,
        x: xMode === "distance" && data.d ? distanceValue(data.d[i] ?? 0, units) : t / 60,
        pace: pace !== null && pace < 1800 ? pace : null,
        gap: gapPace !== null && gapPace < 1800 ? gapPace : null,
        speed: spd !== null ? speedValue(spd, units) : null,
        hr: data.hr?.[i] ?? null,
        alt: data.alt?.[i] != null ? elevationValue(data.alt[i]!, units) : null,
        cad: data.cad?.[i] != null ? data.cad[i]! * cadenceMultiplier : null,
        pwr: data.pwr?.[i] ?? null,
        temp: data.temp?.[i] ?? null,
        grade: data.grade?.[i] ?? null,
      };
    });
  }, [data, units, usesPace, xMode, cadenceMultiplier]);

  // replay animation ("flyover"): advance through the activity at `speed`× real time
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let pos = replayIdx ?? 0;
    const total = data.t[data.t.length - 1] || 1;
    let clock = data.t[pos] ?? 0;
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      clock += dt * speed;
      while (pos < data.t.length - 1 && data.t[pos + 1] <= clock) pos++;
      setReplayIdx(pos);
      if (clock >= total) {
        setPlaying(false);
        return;
      }
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => {
      if (raf.current) cancelAnimationFrame(raf.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restart loop only when play state / speed changes
  }, [playing, speed]);

  const active = hover ?? replayIdx;
  const markerPos: [number, number] | null =
    active !== null && data.lat?.[active] != null && data.lng?.[active] != null
      ? [data.lat[active]!, data.lng[active]!]
      : null;

  const highlight = useMemo(() => {
    if (!highlightRange || !data.lat || !data.lng) return null;
    const pts: [number, number][] = [];
    data.t.forEach((t, i) => {
      if (t >= highlightRange[0] && t <= highlightRange[1] && data.lat![i] != null && data.lng![i] != null)
        pts.push([data.lat![i]!, data.lng![i]!]);
    });
    return pts;
  }, [highlightRange, data]);

  const metrics: { key: Metric; label: string; unit: string; fmt: (v: number) => string; area?: boolean; reversed?: boolean }[] = [];
  if (usesPace && data.spd) {
    metrics.push({ key: "pace", label: "Pace", unit: `/${distanceUnit(units)}`, fmt: (v) => formatDuration(v), reversed: true });
  } else if (data.spd) {
    metrics.push({ key: "speed", label: "Speed", unit: speedUnit(units), fmt: (v) => v.toFixed(1) });
  }
  if (data.hr) metrics.push({ key: "hr", label: "Heart rate", unit: "bpm", fmt: (v) => String(Math.round(v)) });
  if (data.pwr) metrics.push({ key: "pwr", label: "Power", unit: "W", fmt: (v) => String(Math.round(v)) });
  if (data.cad)
    metrics.push({ key: "cad", label: "Cadence", unit: cadenceMultiplier === 2 ? "spm" : "rpm", fmt: (v) => String(Math.round(v)) });
  if (data.alt) metrics.push({ key: "alt", label: "Elevation", unit: elevationUnit(units), fmt: (v) => String(Math.round(v)), area: true });
  if (data.grade) metrics.push({ key: "grade", label: "Grade", unit: "%", fmt: (v) => v.toFixed(1) });
  if (data.temp) metrics.push({ key: "temp", label: "Temperature", unit: "°C", fmt: (v) => v.toFixed(0) });

  const activeRow = active !== null ? rows[active] : null;
  const xLabel = xMode === "distance" ? distanceUnit(units) : "min";

  return (
    <div className="space-y-4">
      {data.route ? (
        <div className="relative">
          <RouteMap route={data.route} marker={markerPos} highlight={highlight} className="h-80 sm:h-[26rem]" />
          <div className="absolute bottom-3 left-3 z-[2] flex items-center gap-2 rounded-md bg-white/95 px-2 py-1.5 text-xs shadow">
            <button
              type="button"
              className="rounded p-1 hover:bg-canvas"
              aria-label={playing ? "Pause replay" : "Play replay"}
              onClick={() => {
                if (!playing && replayIdx !== null && replayIdx >= data.t.length - 1) setReplayIdx(0);
                setPlaying((p) => !p);
              }}
            >
              {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            </button>
            <button
              type="button"
              className="rounded p-1 hover:bg-canvas"
              aria-label="Reset replay"
              onClick={() => {
                setPlaying(false);
                setReplayIdx(null);
              }}
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <select
              aria-label="Replay speed"
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
              className="rounded border border-line bg-white px-1 py-0.5"
            >
              {[10, 30, 60, 120, 300].map((s) => (
                <option key={s} value={s}>
                  {s}×
                </option>
              ))}
            </select>
            {replayIdx !== null ? (
              <span className="tabular text-muted">
                {formatDuration(data.t[replayIdx])}
                {data.d?.[replayIdx] != null ? ` · ${distanceValue(data.d[replayIdx]!, units).toFixed(2)} ${distanceUnit(units)}` : ""}
              </span>
            ) : (
              <span className="text-muted">Replay</span>
            )}
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="tabular flex min-h-6 flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
          {activeRow ? (
            <>
              <span>
                <b className="text-ink">{formatDuration(activeRow.t)}</b> elapsed
              </span>
              {data.d ? (
                <span>
                  <b className="text-ink">{distanceValue(data.d[activeRow.i] ?? 0, units).toFixed(2)}</b> {distanceUnit(units)}
                </span>
              ) : null}
              {metrics.map((m) => {
                const v = activeRow[m.key as keyof typeof activeRow] as number | null;
                return v === null || v === undefined ? null : (
                  <span key={m.key}>
                    {m.label}: <b className="text-ink">{m.fmt(v)}</b> {m.unit}
                  </span>
                );
              })}
              {usesPace && activeRow.gap !== null ? (
                <span>
                  GAP: <b className="text-ink">{formatDuration(activeRow.gap)}</b> /{distanceUnit(units)}
                </span>
              ) : null}
            </>
          ) : (
            <span>Hover the charts to inspect any point; it is shown on the map.</span>
          )}
        </div>
        {data.d ? (
          <div className="flex rounded-md border border-line bg-white p-0.5 text-xs">
            {(["distance", "time"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setXMode(m)}
                className={`rounded px-2 py-1 ${xMode === m ? "bg-canvas font-semibold text-ink" : "text-muted"}`}
              >
                {m === "distance" ? "Distance" : "Time"}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="space-y-1" onMouseLeave={() => setHover(null)}>
        {metrics.map((m, mi) => {
          const values = rows.map((r) => r[m.key as keyof typeof r] as number | null).filter((v): v is number => v !== null);
          if (!values.length) return null;
          const showX = mi === metrics.length - 1;
          const ChartImpl = m.area ? AreaChart : LineChart;
          let domain: [number, number] | ["auto", "auto"] = ["auto", "auto"];
          if (m.key === "pace") {
            const sorted = [...values].sort((a, b) => a - b);
            const lo = sorted[Math.floor(sorted.length * 0.01)];
            const hi = sorted[Math.floor(sorted.length * 0.97)];
            domain = [Math.floor(lo / 15) * 15, Math.ceil(hi / 15) * 15];
          }
          return (
            <div key={m.key} className="rounded-md border border-line bg-white px-2 pt-2">
              <div className="flex items-baseline justify-between px-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
                <span style={{ color: COLORS[m.key] }}>{m.label}</span>
                <span className="font-normal normal-case">{m.unit}</span>
              </div>
              <ResponsiveContainer width="100%" height={showX ? 130 : 105}>
                <ChartImpl
                  data={rows}
                  syncId="activity"
                  margin={{ top: 4, right: 8, bottom: 0, left: 0 }}
                  onMouseMove={(st: { activeTooltipIndex?: number | string | null }) => {
                    const idx = st?.activeTooltipIndex;
                    if (idx !== undefined && idx !== null && idx !== "") setHover(Number(idx));
                  }}
                >
                  <CartesianGrid stroke="#eef0f3" vertical={false} />
                  <XAxis
                    dataKey="x"
                    type="number"
                    domain={["dataMin", "dataMax"]}
                    tickFormatter={(v: number) => (xMode === "distance" ? v.toFixed(v >= 10 ? 0 : 1) : formatDuration(v * 60))}
                    tick={{ fontSize: 10, fill: "#9aa1ab" }}
                    hide={!showX}
                    unit={showX && xMode === "distance" ? ` ${xLabel}` : undefined}
                  />
                  <YAxis
                    width={44}
                    tick={{ fontSize: 10, fill: "#9aa1ab" }}
                    tickFormatter={(v: number) => m.fmt(v)}
                    reversed={m.reversed}
                    domain={domain}
                    allowDataOverflow={m.key === "pace"}
                  />
                  <Tooltip content={() => null} cursor={{ stroke: "#1d2025", strokeWidth: 1 }} isAnimationActive={false} />
                  {m.area ? (
                    <Area
                      type="monotone"
                      dataKey={m.key}
                      stroke={COLORS[m.key]}
                      fill={COLORS[m.key]}
                      fillOpacity={0.25}
                      isAnimationActive={false}
                      connectNulls
                      dot={false}
                    />
                  ) : (
                    <Line
                      type="monotone"
                      dataKey={m.key}
                      stroke={COLORS[m.key]}
                      strokeWidth={1.5}
                      dot={false}
                      isAnimationActive={false}
                      connectNulls={false}
                    />
                  )}
                  {m.key === "pace" && data.gap ? (
                    <Line
                      type="monotone"
                      dataKey="gap"
                      stroke={COLORS.gap}
                      strokeDasharray="4 3"
                      strokeWidth={1}
                      dot={false}
                      isAnimationActive={false}
                    />
                  ) : null}
                </ChartImpl>
              </ResponsiveContainer>
            </div>
          );
        })}
        {usesPace && data.gap ? (
          <p className="px-1 text-[11px] text-muted">Dashed line: grade-adjusted pace (Minetti et al. 2002 energy-cost model).</p>
        ) : null}
      </div>
      {activeRow === null && !data.route && !metrics.length ? (
        <p className="text-sm text-muted">{formatPace(null, units)}</p>
      ) : null}
    </div>
  );
}
