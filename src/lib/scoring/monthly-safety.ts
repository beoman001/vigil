import type { SafetyTier } from '@/types/domain';

export interface MonthlySafetyInput {
  totalDrivingHours: number;
  avgAlertness: number;
  totalSleepEvents: number;
  speedingPercentOfDrivingTime: number; // 0..100
  avgRestHoursBetweenShifts: number;
  avgDailyDrivingHours: number;
  tripAlertnessValues: number[];
}

export interface MonthlySafetyResult {
  eligible: boolean;
  drivingHours: number;
  avgAlertness: number;
  sleepScore: number;
  speedScore: number;
  restScore: number;
  workloadScore: number;
  consistencyScore: number;
  safetyScore: number | null;
  tier: SafetyTier;
  suggestedBonusUsd: number; // ADVISORY SUGGESTION ONLY
}

export function stdDev(values: readonly number[]): number {
  if (values.length <= 1) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance =
    values.reduce((sum, v) => sum + (v - mean) * (v - mean), 0) / values.length;
  return Math.sqrt(variance);
}

export function classifySafetyTier(score: number | null, eligible: boolean): SafetyTier {
  if (!eligible || score === null) return 'Insufficient Data';
  if (score >= 90) return 'Gold';
  if (score >= 80) return 'Silver';
  if (score >= 70) return 'Standard';
  if (score >= 50) return 'Coaching Needed';
  return 'Safety Review';
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

export function computeMonthlySafetyScore(input: MonthlySafetyInput): MonthlySafetyResult {
  const drivingHours = Math.max(0, input.totalDrivingHours);
  const eligible = drivingHours >= 20;

  const avgAlertness = Math.max(0, Math.min(100, input.avgAlertness));

  const sleepEventsPer10DrivingHours =
    drivingHours > 0 ? (input.totalSleepEvents / drivingHours) * 10 : 0;
  const sleepScore = 100 - Math.min(100, 25 * sleepEventsPer10DrivingHours);

  const speedScore =
    100 - Math.min(100, 5 * Math.max(0, input.speedingPercentOfDrivingTime));

  const restScore = Math.min(100, (Math.max(0, input.avgRestHoursBetweenShifts) / 8) * 100);

  const workloadScore =
    input.avgDailyDrivingHours <= 9
      ? 100
      : Math.max(0, 100 - 25 * (input.avgDailyDrivingHours - 9));

  const tripStdDev = stdDev(input.tripAlertnessValues);
  const consistencyScore = Math.max(0, 100 - 2 * tripStdDev);

  const rawSafetyScore =
    0.4 * avgAlertness +
    0.2 * sleepScore +
    0.1 * speedScore +
    0.1 * restScore +
    0.1 * workloadScore +
    0.1 * consistencyScore;

  const safetyScore = eligible ? round2(Math.max(0, Math.min(100, rawSafetyScore))) : null;
  const tier = classifySafetyTier(safetyScore, eligible);

  // Advisory bonus suggestion only; employer makes all final compensation decisions.
  let suggestedBonusUsd = 0;
  if (eligible && safetyScore !== null) {
    if (tier === 'Gold') suggestedBonusUsd = 250;
    else if (tier === 'Silver') suggestedBonusUsd = 125;
  }

  return {
    eligible,
    drivingHours: round2(drivingHours),
    avgAlertness: round2(avgAlertness),
    sleepScore: round2(sleepScore),
    speedScore: round2(speedScore),
    restScore: round2(restScore),
    workloadScore: round2(workloadScore),
    consistencyScore: round2(consistencyScore),
    safetyScore,
    tier,
    suggestedBonusUsd,
  };
}
