import type { DriverAlertState } from '@/types/domain';
import type { EyewearStatus } from './eyewear-analyzer';

export interface AlertnessInput {
  perclos: number;
  avgClosure30: number;
  yawnCountLast5min: number;
  nodCountLast2min: number;
  fractionLast30sLookingAwayOrNoFace: number;
  sleepingEyeOverride?: boolean;
  noFaceDistracted?: boolean;
  noFaceDrowsy?: boolean;
  debugForceDrowsy?: boolean;
  eyewearStatus?: EyewearStatus;
}

export interface AlertnessCalculation {
  nPerclos: number;
  nClosure: number;
  nYawn: number;
  nNod: number;
  nDistract: number;
  risk: number;
  alertnessRaw: number;
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function clamp100(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

export function computeAlertnessRisk(input: AlertnessInput): AlertnessCalculation {
  const nPerclos = clamp01(input.perclos / 0.3);
  const nClosure = clamp01((input.avgClosure30 - 0.1) / 0.5);
  const nYawn = clamp01(input.yawnCountLast5min / 3);
  const nNod = clamp01(input.nodCountLast2min / 4);
  const nDistract = clamp01(input.fractionLast30sLookingAwayOrNoFace / 0.4);

  const isSunglasses = input.eyewearStatus === 'sunglasses_detected';
  const risk = isSunglasses
    ? // Multi-signal fallback when cooling glass / tinted eyewear occludes the eyes:
      // prioritize unobstructed 3D head nods, mouth yawns (MAR), and gaze distraction.
      0.38 * nNod + 0.32 * nYawn + 0.2 * nDistract + 0.1 * nClosure
    : 0.4 * nPerclos +
      0.2 * nClosure +
      0.15 * nYawn +
      0.15 * nNod +
      0.1 * nDistract;

  const alertnessRaw = clamp100(100 * (1 - risk));

  return {
    nPerclos,
    nClosure,
    nYawn,
    nNod,
    nDistract,
    risk,
    alertnessRaw,
  };
}

export function applyAlertnessEMA(alertnessRaw: number, previousAlertness: number): number {
  return clamp100(0.2 * alertnessRaw + 0.8 * previousAlertness);
}

const STATE_RANK: Record<DriverAlertState, number> = {
  SLEEPING: 0,
  DROWSY: 1,
  DISTRACTED: 2,
  ALERT: 3,
};

/**
 * Determines target state from score with +5 recovery margin when moving upward.
 */
export function classifyWithHysteresis(
  score: number,
  currentState: DriverAlertState
): DriverAlertState {
  // Base classification without recovery bonus
  let baseTarget: DriverAlertState = 'ALERT';
  if (score < 30) {
    baseTarget = 'SLEEPING';
  } else if (score < 60) {
    baseTarget = 'DROWSY';
  } else if (score < 80) {
    baseTarget = 'DISTRACTED';
  }

  // Moving downward or staying equal needs no extra margin
  if (STATE_RANK[baseTarget] <= STATE_RANK[currentState]) {
    return baseTarget;
  }

  // Moving upward requires +5 extra points above the next threshold
  if (currentState === 'SLEEPING') {
    if (score >= 85) return 'ALERT';
    if (score >= 65) return 'DISTRACTED';
    if (score >= 35) return 'DROWSY';
    return 'SLEEPING';
  }

  if (currentState === 'DROWSY') {
    if (score >= 85) return 'ALERT';
    if (score >= 65) return 'DISTRACTED';
    return 'DROWSY';
  }

  if (currentState === 'DISTRACTED') {
    if (score >= 85) return 'ALERT';
    return 'DISTRACTED';
  }

  return 'ALERT';
}

export const STATE_PERSISTENCE_MS = 1000;

export class AlertnessEngine {
  private alertness = 100;
  private state: DriverAlertState = 'ALERT';
  private pendingState: DriverAlertState | null = null;
  private pendingSinceMs: number | null = null;

  reset(): void {
    this.alertness = 100;
    this.state = 'ALERT';
    this.pendingState = null;
    this.pendingSinceMs = null;
  }

  getState(): DriverAlertState {
    return this.state;
  }

  getAlertness(): number {
    return this.alertness;
  }

  step(
    nowMs: number,
    input: AlertnessInput
  ): {
    alertness: number;
    alertnessRaw: number;
    risk: number;
    state: DriverAlertState;
    hardOverride: boolean;
  } {
    const calc = computeAlertnessRisk(input);
    let smoothed = applyAlertnessEMA(calc.alertnessRaw, this.alertness);

    // Hard overrides take immediate priority over normal scoring & persistence delay.
    // When cooling glasses/sunglasses occlude the eye ROI, require corroborating head-nod/yawn
    // or sustained low alertness before letting eye-closure alone trigger SLEEPING.
    const corroboratedEyeSleep =
      input.eyewearStatus !== 'sunglasses_detected' ||
      input.nodCountLast2min >= 1 ||
      input.yawnCountLast5min >= 2 ||
      this.alertness < 45;

    if (input.sleepingEyeOverride && corroboratedEyeSleep) {
      this.alertness = Math.min(smoothed, 15);
      this.state = 'SLEEPING';
      this.pendingState = null;
      this.pendingSinceMs = null;
      return {
        alertness: this.alertness,
        alertnessRaw: calc.alertnessRaw,
        risk: calc.risk,
        state: 'SLEEPING',
        hardOverride: true,
      };
    }

    if (input.debugForceDrowsy) {
      this.alertness = Math.min(smoothed, 35);
      this.state = 'DROWSY';
      this.pendingState = null;
      this.pendingSinceMs = null;
      return {
        alertness: this.alertness,
        alertnessRaw: calc.alertnessRaw,
        risk: calc.risk,
        state: 'DROWSY',
        hardOverride: true,
      };
    }

    if (input.noFaceDrowsy) {
      smoothed = Math.min(smoothed, 45);
      if (STATE_RANK[this.state] > STATE_RANK.DROWSY) {
        this.state = 'DROWSY';
        this.pendingState = null;
        this.pendingSinceMs = null;
      }
      this.alertness = smoothed;
      return {
        alertness: this.alertness,
        alertnessRaw: calc.alertnessRaw,
        risk: calc.risk,
        state: this.state,
        hardOverride: true,
      };
    }

    if (input.noFaceDistracted) {
      smoothed = Math.min(smoothed, 68);
    }

    this.alertness = smoothed;
    const candidateState = classifyWithHysteresis(this.alertness, this.state);

    if (candidateState === this.state) {
      this.pendingState = null;
      this.pendingSinceMs = null;
    } else {
      const sameDirectionWorsening =
        this.pendingState !== null &&
        STATE_RANK[candidateState] < STATE_RANK[this.state] &&
        STATE_RANK[candidateState] <= STATE_RANK[this.pendingState];

      if (this.pendingState !== candidateState) {
        this.pendingState = candidateState;
        if (!sameDirectionWorsening || this.pendingSinceMs === null) {
          this.pendingSinceMs = nowMs;
        }
      }

      if (
        this.pendingSinceMs !== null &&
        nowMs - this.pendingSinceMs >= STATE_PERSISTENCE_MS
      ) {
        this.state = candidateState;
        this.pendingState = null;
        this.pendingSinceMs = null;
      }
    }

    return {
      alertness: this.alertness,
      alertnessRaw: calc.alertnessRaw,
      risk: calc.risk,
      state: this.state,
      hardOverride: false,
    };
  }
}
