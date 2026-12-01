import { clamp } from "./stats";

/**
 * Energy cost of running (J·kg⁻¹·m⁻¹) as a function of gradient, from
 * Minetti A.E. et al. (2002) "Energy cost of walking and running at extreme
 * uphill and downhill slopes", J Appl Physiol 93:1039-1046.
 * Valid for gradients between −45% and +45% (as a fraction).
 */
export function minettiRunningCost(grade: number): number {
  const i = clamp(grade, -0.45, 0.45);
  return 155.4 * i ** 5 - 30.4 * i ** 4 - 43.3 * i ** 3 + 46.3 * i ** 2 + 19.5 * i + 3.6;
}

/** Multiplier converting actual speed on a grade into the equivalent flat-ground speed. */
export function gapFactor(grade: number): number {
  return minettiRunningCost(grade) / 3.6;
}
