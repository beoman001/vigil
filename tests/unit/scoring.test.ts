import { describe, expect, it } from 'vitest';
import { calculateTripPoints } from '@/lib/scoring/points';
import { computeMonthlySafetyScore } from '@/lib/scoring/monthly-safety';

describe('Trip Points & Monthly SafetyScore Formulas', () => {
  it('awards clean trip bonus for >=30m trip with 0 drowsy minutes and 0 sleep events', () => {
    const res = calculateTripPoints({
      durationSeconds: 30 * 60,
      alertSeconds: 30 * 60,
      distractedSeconds: 0,
      drowsySeconds: 0,
      speedingSeconds: 0,
      sleepEvents: 0,
      harshBrakes: 0,
    });

    expect(res.cleanTripBonus).toBe(20);
    expect(res.points).toBe(50); // 30 alert + 20 bonus
  });

  it('applies penalties for drowsy minutes, sleep events, speeding, and harsh brakes', () => {
    const res = calculateTripPoints({
      durationSeconds: 40 * 60,
      alertSeconds: 30 * 60,
      distractedSeconds: 5 * 60,
      drowsySeconds: 5 * 60,
      speedingSeconds: 2 * 60,
      sleepEvents: 1,
      harshBrakes: 2,
    });

    // +30 - 5 - 15 - 25 - 4 - 6 + 0 = -25
    expect(res.cleanTripBonus).toBe(0);
    expect(res.points).toBe(-25);
  });

  it('computes Monthly SafetyScore, tiers, and eligibility (>=20h)', () => {
    const gold = computeMonthlySafetyScore({
      totalDrivingHours: 32,
      avgAlertness: 96,
      totalSleepEvents: 0,
      speedingPercentOfDrivingTime: 0,
      avgRestHoursBetweenShifts: 9,
      avgDailyDrivingHours: 7,
      tripAlertnessValues: [95, 96, 97],
    });
    expect(gold.eligible).toBe(true);
    expect(gold.tier).toBe('Gold');
    expect(gold.safetyScore).toBeGreaterThanOrEqual(90);

    const ineligible = computeMonthlySafetyScore({
      totalDrivingHours: 12,
      avgAlertness: 95,
      totalSleepEvents: 0,
      speedingPercentOfDrivingTime: 0,
      avgRestHoursBetweenShifts: 8,
      avgDailyDrivingHours: 6,
      tripAlertnessValues: [95, 95],
    });
    expect(ineligible.eligible).toBe(false);
    expect(ineligible.safetyScore).toBeNull();
    expect(ineligible.tier).toBe('Insufficient Data');
  });
});
