import type { FitnessPoint } from "./load";
import { mean, stdev } from "./stats";

export interface TrainingStatus {
  ctl: number;
  atl: number;
  tsb: number;
  /** CTL change over the last 7 days */
  rampPerWeek: number;
  /** load in the last 7 days */
  acute7: number;
  /** average weekly load over the last 28 days */
  chronicWeekly: number;
  /** acute:chronic workload ratio (rolling sums, Gabbett 2016) */
  acwr: number | null;
  /** Foster (1998) training monotony over the last 7 days: mean / SD of daily load */
  monotony: number | null;
  /** Foster strain = weekly load × monotony */
  strain: number | null;
  /** suggested load range for the next 7 days, keeping ACWR within 0.8–1.3 */
  weeklyRange: [number, number] | null;
  status: { key: "building" | "maintaining" | "recovering" | "detraining" | "overreaching" | "insufficient"; label: string; detail: string };
}

export function trainingStatus(series: FitnessPoint[]): TrainingStatus | null {
  const n = series.length;
  if (!n) return null;
  const last = series[n - 1];
  const weekAgo = series[Math.max(0, n - 8)];
  const last7 = series.slice(-7).map((p) => p.load);
  const last28 = series.slice(-28).map((p) => p.load);
  const acute7 = last7.reduce((a, b) => a + b, 0);
  const chronicWeekly = (last28.reduce((a, b) => a + b, 0) / Math.max(1, last28.length)) * 7;
  const acwr = chronicWeekly > 0 && n >= 21 ? acute7 / chronicWeekly : null;
  const m = mean(last7);
  const sd = stdev(last7);
  const monotony = m !== null && sd !== null && sd > 0 ? m / sd : null;
  const strain = monotony !== null ? acute7 * monotony : null;
  const rampPerWeek = last.ctl - weekAgo.ctl;
  const weeklyRange: [number, number] | null = chronicWeekly > 0 && n >= 21 ? [chronicWeekly * 0.8, chronicWeekly * 1.3] : null;

  let status: TrainingStatus["status"];
  const recentLoad = series.slice(-14).reduce((a, p) => a + p.load, 0);
  if (n < 21) {
    status = {
      key: "insufficient",
      label: "Collecting data",
      detail: "At least three weeks of history are needed for a reliable training status.",
    };
  } else if (recentLoad === 0) {
    status = { key: "detraining", label: "Detraining", detail: "No recorded training load in the last 14 days." };
  } else if (acwr !== null && acwr > 1.5) {
    status = {
      key: "overreaching",
      label: "Overreaching",
      detail: `This week's load is ${acwr.toFixed(2)}× your 4-week average. Ratios above 1.5 are associated with higher injury risk.`,
    };
  } else if (rampPerWeek > 1) {
    status = { key: "building", label: "Building fitness", detail: `Fitness (CTL) rose ${rampPerWeek.toFixed(1)} in the last 7 days.` };
  } else if (rampPerWeek < -1 && last.tsb > 5) {
    status = { key: "recovering", label: "Recovering", detail: `Fitness eased ${Math.abs(rampPerWeek).toFixed(1)} while form is positive (${last.tsb.toFixed(0)}).` };
  } else if (rampPerWeek < -1) {
    status = { key: "detraining", label: "Losing fitness", detail: `Fitness (CTL) fell ${Math.abs(rampPerWeek).toFixed(1)} in the last 7 days.` };
  } else {
    status = { key: "maintaining", label: "Maintaining", detail: "Fitness is stable week over week." };
  }
  return { ctl: last.ctl, atl: last.atl, tsb: last.tsb, rampPerWeek, acute7, chronicWeekly, acwr, monotony, strain, weeklyRange, status };
}
