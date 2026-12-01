"use client";

import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export type FormatKind = "int" | "dec1" | "dec2" | "duration" | "percent" | "raw";

export function fmtValue(v: number | null | undefined, kind: FormatKind, unit = ""): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "–";
  let s: string;
  switch (kind) {
    case "int":
      s = Math.round(v).toLocaleString();
      break;
    case "dec1":
      s = v.toFixed(1);
      break;
    case "dec2":
      s = v.toFixed(2);
      break;
    case "percent":
      s = `${v.toFixed(1)}%`;
      break;
    case "duration": {
      const t = Math.round(v);
      const h = Math.floor(t / 3600);
      const m = Math.floor((t % 3600) / 60);
      const sec = t % 60;
      s = h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
      break;
    }
    default:
      s = String(v);
  }
  return unit ? `${s} ${unit}` : s;
}

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const dateFmtY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const monthFmt = new Intl.DateTimeFormat("en-US", { month: "short", year: "2-digit", timeZone: "UTC" });

export interface SeriesDef {
  key: string;
  label: string;
  color: string;
  type?: "line" | "area" | "bar" | "scatter";
  dashed?: boolean;
  yAxis?: "left" | "right";
  strokeWidth?: number;
}

/**
 * Time-series chart. `x` is epoch ms (UTC midnight for dates).
 */
export function TimeSeriesChart({
  data,
  series,
  yFormat = "dec1",
  yUnit = "",
  rightFormat,
  rightUnit = "",
  height = 260,
  reversed = false,
  refLines = [],
  bands = [],
  yDomain,
  showLegend = true,
  todayX,
}: {
  data: Record<string, number | null>[];
  series: SeriesDef[];
  yFormat?: FormatKind;
  yUnit?: string;
  rightFormat?: FormatKind;
  rightUnit?: string;
  height?: number;
  reversed?: boolean;
  refLines?: { y: number; label: string; color?: string; yAxis?: "left" | "right" }[];
  bands?: { y1: number; y2: number; color: string; label?: string }[];
  yDomain?: [number | "auto" | "dataMin" | "dataMax", number | "auto" | "dataMin" | "dataMax"];
  showLegend?: boolean;
  todayX?: number;
}) {
  if (!data.length) return null;
  const span = (data[data.length - 1].x ?? 0) - (data[0].x ?? 0);
  const tickFmt = (v: number) => (span > 400 * 86400000 ? monthFmt.format(v) : dateFmt.format(v));
  const hasRight = series.some((s) => s.yAxis === "right");
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 8, right: hasRight ? 4 : 12, bottom: 0, left: 0 }}>
        <CartesianGrid stroke="#eef0f3" vertical={false} />
        <XAxis
          dataKey="x"
          type="number"
          scale="time"
          domain={["dataMin", "dataMax"]}
          tickFormatter={tickFmt}
          tick={{ fontSize: 11, fill: "#9aa1ab" }}
          minTickGap={30}
        />
        <YAxis
          yAxisId="left"
          width={52}
          tick={{ fontSize: 11, fill: "#9aa1ab" }}
          tickFormatter={(v: number) => fmtValue(v, yFormat)}
          reversed={reversed}
          domain={yDomain ?? ["auto", "auto"]}
        />
        {hasRight ? (
          <YAxis
            yAxisId="right"
            orientation="right"
            width={44}
            tick={{ fontSize: 11, fill: "#9aa1ab" }}
            tickFormatter={(v: number) => fmtValue(v, rightFormat ?? yFormat)}
          />
        ) : null}
        {bands.map((b, i) => (
          <ReferenceArea key={i} yAxisId="left" y1={b.y1} y2={b.y2} fill={b.color} fillOpacity={0.12} ifOverflow="hidden" />
        ))}
        {refLines.map((r, i) => (
          <ReferenceLine
            key={i}
            yAxisId={r.yAxis ?? "left"}
            y={r.y}
            stroke={r.color ?? "#9aa1ab"}
            strokeDasharray="4 4"
            label={{ value: r.label, position: "insideTopLeft", fontSize: 10, fill: r.color ?? "#646b76" }}
          />
        ))}
        {todayX ? <ReferenceLine yAxisId="left" x={todayX} stroke="#9aa1ab" strokeDasharray="2 3" label={{ value: "today", fontSize: 10, fill: "#646b76", position: "insideTopRight" }} /> : null}
        <Tooltip
          labelFormatter={(v) => dateFmtY.format(Number(v))}
          formatter={(value, name, item) => {
            const s = series.find((x) => x.key === item?.dataKey);
            const right = s?.yAxis === "right";
            return [fmtValue(Number(value), right ? (rightFormat ?? yFormat) : yFormat, right ? rightUnit : yUnit), name];
          }}
          contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: "#e3e5ea" }}
        />
        {showLegend && series.length > 1 ? <Legend wrapperStyle={{ fontSize: 12 }} iconType="plainline" /> : null}
        {series.map((s) => {
          const common = {
            dataKey: s.key,
            name: s.label,
            yAxisId: s.yAxis ?? "left",
            isAnimationActive: false,
          };
          if (s.type === "bar") return <Bar key={s.key} {...common} fill={s.color} fillOpacity={0.6} maxBarSize={8} />;
          if (s.type === "scatter") return <Scatter key={s.key} {...common} fill={s.color} />;
          if (s.type === "area")
            return <Area key={s.key} {...common} type="monotone" stroke={s.color} fill={s.color} fillOpacity={0.15} strokeWidth={s.strokeWidth ?? 2} dot={false} connectNulls />;
          return (
            <Line
              key={s.key}
              {...common}
              type="monotone"
              stroke={s.color}
              strokeWidth={s.strokeWidth ?? 2}
              strokeDasharray={s.dashed ? "5 4" : undefined}
              dot={data.length < 40 ? { r: 2.5 } : false}
              connectNulls
            />
          );
        })}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

/** Categorical bar chart (weekly / monthly totals). */
export function BarsChart({
  data,
  series,
  yFormat = "dec1",
  yUnit = "",
  height = 220,
  stacked = false,
  refLine,
}: {
  data: Record<string, string | number | null>[];
  series: { key: string; label: string; color: string }[];
  yFormat?: FormatKind;
  yUnit?: string;
  height?: number;
  stacked?: boolean;
  refLine?: { y: number; label: string };
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid stroke="#eef0f3" vertical={false} />
        <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#9aa1ab" }} interval="preserveStartEnd" minTickGap={10} />
        <YAxis width={48} tick={{ fontSize: 11, fill: "#9aa1ab" }} tickFormatter={(v: number) => fmtValue(v, yFormat)} />
        <Tooltip
          formatter={(value, name) => [fmtValue(Number(value), yFormat, yUnit), name]}
          contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: "#e3e5ea" }}
          cursor={{ fill: "#f5f6f8" }}
        />
        {series.length > 1 ? <Legend wrapperStyle={{ fontSize: 12 }} /> : null}
        {refLine ? (
          <ReferenceLine y={refLine.y} stroke="#0a8575" strokeDasharray="4 4" label={{ value: refLine.label, fontSize: 10, fill: "#0a8575", position: "insideTopLeft" }} />
        ) : null}
        {series.map((s) => (
          <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} stackId={stacked ? "a" : undefined} radius={stacked ? 0 : [3, 3, 0, 0]} isAnimationActive={false} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

const durLabel = (s: number) => (s < 60 ? `${s}s` : s < 3600 ? `${Math.round(s / 60)}m` : `${(s / 3600).toFixed(s % 3600 ? 1 : 0)}h`);

/** Mean-maximal power curve on a log duration axis. */
export function PowerCurveChart({
  data,
  series,
  height = 280,
  unit = "W",
}: {
  data: { d: number; [k: string]: number | null }[];
  series: { key: string; label: string; color: string }[];
  height?: number;
  unit?: string;
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
        <CartesianGrid stroke="#eef0f3" />
        <XAxis
          dataKey="d"
          type="number"
          scale="log"
          domain={["dataMin", "dataMax"]}
          ticks={[1, 5, 15, 60, 300, 1200, 3600, 7200].filter((x) => x >= (data[0]?.d ?? 1) && x <= (data[data.length - 1]?.d ?? 1))}
          tickFormatter={durLabel}
          tick={{ fontSize: 11, fill: "#9aa1ab" }}
        />
        <YAxis width={44} tick={{ fontSize: 11, fill: "#9aa1ab" }} />
        <Tooltip
          labelFormatter={(v) => durLabel(Number(v))}
          formatter={(value, name) => [`${Math.round(Number(value))} ${unit}`, name]}
          contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: "#e3e5ea" }}
        />
        {series.length > 1 ? <Legend wrapperStyle={{ fontSize: 12 }} iconType="plainline" /> : null}
        {series.map((s) => (
          <Line key={s.key} dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2} dot={false} type="monotone" connectNulls isAnimationActive={false} />
        ))}
      </ComposedChart>
    </ResponsiveContainer>
  );
}
