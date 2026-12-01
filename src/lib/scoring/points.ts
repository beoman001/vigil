export interface TripPointsInput {
  durationSeconds: number;
  alertSeconds: number;
  distractedSeconds: number;
  drowsySeconds: number;
  speedingSeconds: number;
  sleepEvents: number;
  harshBrakes: number;
}

export interface TripPointsResult {
  durationMinutes: number;
  alertMinutes: number;
  distractedMinutes: number;
  drowsyMinutes: number;
  speedingMinutes: number;
  cleanTripBonus: number;
  points: number;
}

function roundMinutes(seconds: number): number {
  return Math.round((Math.max(0, seconds) / 60) * 100) / 100;
}

/**
 * Computes driver trip points using second-accurate durations rounded to 2 decimal minutes:
 * points = +1*alertMinutes - 1*distractedMinutes - 3*drowsyMinutes - 25*sleepEvents
 *          - 2*speedingMinutes - 3*harshBrakes + cleanTripBonus
 */
export function calculateTripPoints(input: TripPointsInput): TripPointsResult {
  const durationMinutes = roundMinutes(input.durationSeconds);
  const alertMinutes = roundMinutes(input.alertSeconds);
  const distractedMinutes = roundMinutes(input.distractedSeconds);
  const drowsyMinutes = roundMinutes(input.drowsySeconds);
  const speedingMinutes = roundMinutes(input.speedingSeconds);

  const cleanTripBonus =
    durationMinutes >= 30 && drowsyMinutes === 0 && input.sleepEvents === 0 ? 20 : 0;

  const rawPoints =
    1 * alertMinutes -
    1 * distractedMinutes -
    3 * drowsyMinutes -
    25 * Math.max(0, input.sleepEvents) -
    2 * speedingMinutes -
    3 * Math.max(0, input.harshBrakes) +
    cleanTripBonus;

  return {
    durationMinutes,
    alertMinutes,
    distractedMinutes,
    drowsyMinutes,
    speedingMinutes,
    cleanTripBonus,
    points: Math.round(rawPoints),
  };
}
