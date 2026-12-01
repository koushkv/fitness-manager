export interface DailyHealth {
  date: string;
  weightKg?: number;
  bodyFatPct?: number;
  restingHr?: number;
  hrvMs?: number;
  sleepHours?: number;
  caloriesIn?: number;
  vo2maxReported?: number;
}

export interface HealthProfile {
  birthDate?: string;
  sex?: "male" | "female";
  heightCm?: number;
}
