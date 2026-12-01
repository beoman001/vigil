export interface CalibrationBaseline {
  baselineEAR: number;
  earClosedThreshold: number;
  baselinePitch: number;
  baselineYaw: number;
  sampleCount: number;
  calibratedAt: number;
}

export interface CalibrationStatus {
  phase: 'idle' | 'calibrating' | 'calibrated' | 'failed';
  progressPct: number;
  secondsRemaining: number;
  sampleCount: number;
  failureReason: string | null;
  baseline: CalibrationBaseline | null;
}

export const CALIBRATION_DURATION_MS = 10_000;
export const MIN_CALIBRATION_FRAMES = 30;
export const MIN_VALID_BASELINE_EAR = 0.16;

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

export class CalibrationSession {
  private startMs: number | null = null;
  private earSamples: number[] = [];
  private pitchSamples: number[] = [];
  private yawSamples: number[] = [];
  private status: CalibrationStatus = {
    phase: 'idle',
    progressPct: 0,
    secondsRemaining: 10,
    sampleCount: 0,
    failureReason: null,
    baseline: null,
  };

  start(nowMs: number): void {
    this.startMs = nowMs;
    this.earSamples = [];
    this.pitchSamples = [];
    this.yawSamples = [];
    this.status = {
      phase: 'calibrating',
      progressPct: 0,
      secondsRemaining: 10,
      sampleCount: 0,
      failureReason: null,
      baseline: null,
    };
  }

  reset(): void {
    this.startMs = null;
    this.earSamples = [];
    this.pitchSamples = [];
    this.yawSamples = [];
    this.status = {
      phase: 'idle',
      progressPct: 0,
      secondsRemaining: 10,
      sampleCount: 0,
      failureReason: null,
      baseline: null,
    };
  }

  getStatus(): CalibrationStatus {
    return this.status;
  }

  addSample(
    nowMs: number,
    sample: { faceDetected: boolean; avgEAR: number; pitch: number; yaw: number }
  ): CalibrationStatus {
    if (this.status.phase !== 'calibrating' || this.startMs === null) {
      return this.status;
    }

    if (sample.faceDetected && Number.isFinite(sample.avgEAR) && sample.avgEAR > 0.05) {
      this.earSamples.push(sample.avgEAR);
      this.pitchSamples.push(sample.pitch);
      this.yawSamples.push(sample.yaw);
    }

    const elapsed = Math.max(0, nowMs - this.startMs);
    const progressPct = Math.min(100, Math.round((elapsed / CALIBRATION_DURATION_MS) * 100));
    const secondsRemaining = Math.max(0, Math.ceil((CALIBRATION_DURATION_MS - elapsed) / 1000));

    if (elapsed < CALIBRATION_DURATION_MS) {
      this.status = {
        phase: 'calibrating',
        progressPct,
        secondsRemaining,
        sampleCount: this.earSamples.length,
        failureReason: null,
        baseline: null,
      };
      return this.status;
    }

    // Finalize calibration after 10 seconds
    if (this.earSamples.length < MIN_CALIBRATION_FRAMES) {
      this.status = {
        phase: 'failed',
        progressPct: 100,
        secondsRemaining: 0,
        sampleCount: this.earSamples.length,
        failureReason: `Insufficient valid face frames (${this.earSamples.length}/${MIN_CALIBRATION_FRAMES} required). Ensure your face is centered and well-lit.`,
        baseline: null,
      };
      return this.status;
    }

    const baselineEAR = median(this.earSamples);
    if (baselineEAR < MIN_VALID_BASELINE_EAR) {
      this.status = {
        phase: 'failed',
        progressPct: 100,
        secondsRemaining: 0,
        sampleCount: this.earSamples.length,
        failureReason: `Measured baseline EAR (${baselineEAR.toFixed(3)}) is too low. Keep eyes open and look straight ahead during calibration.`,
        baseline: null,
      };
      return this.status;
    }

    const earClosedThreshold = Math.max(0.15, 0.75 * baselineEAR);
    const baselinePitch = median(this.pitchSamples);
    const baselineYaw = median(this.yawSamples);

    const baseline: CalibrationBaseline = {
      baselineEAR,
      earClosedThreshold,
      baselinePitch,
      baselineYaw,
      sampleCount: this.earSamples.length,
      calibratedAt: nowMs,
    };

    this.status = {
      phase: 'calibrated',
      progressPct: 100,
      secondsRemaining: 0,
      sampleCount: this.earSamples.length,
      failureReason: null,
      baseline,
    };
    return this.status;
  }
}
