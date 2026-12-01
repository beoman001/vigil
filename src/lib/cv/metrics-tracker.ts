export type ClosureKind = 'none' | 'blink' | 'microsleep' | 'long_closure' | 'sleeping';

export interface FrameInput {
  nowMs: number;
  faceDetected: boolean;
  avgEAR: number;
  mar: number;
  pitch: number;
  yaw: number;
  earClosedThreshold: number;
  baselinePitch: number;
  baselineYaw: number;
}

export interface TrackedCVMetrics {
  ear: number;
  mar: number;
  perclos: number; // 0..1 over 60s sliding window
  pitchDelta: number;
  yawDelta: number;
  eyesClosed: boolean;
  currentClosureSeconds: number;
  closureKind: ClosureKind;
  sleepingEyeOverride: boolean;
  avgClosure30Seconds: number;
  yawnCountLast5min: number;
  nodCountLast2min: number;
  fractionLast30sLookingAwayOrNoFace: number;
  isLookingAway: boolean;
  gazeDirection: 'forward' | 'left' | 'right' | 'down' | 'up' | 'no_face';
  noFaceSeconds: number;
  noFaceDistracted: boolean;
  noFaceDrowsy: boolean;
  newEvents: Array<{
    type: 'yawn' | 'head_nod' | 'looking_away' | 'no_face';
    message: string;
  }>;
}

interface TimeSlice {
  endMs: number;
  dtMs: number;
  flagged: boolean;
}

interface ClosureRecord {
  endedAtMs: number;
  durationSec: number;
}

const PERCLOS_WINDOW_MS = 60_000;
const DISTRACT_WINDOW_MS = 30_000;
const CLOSURE_WINDOW_MS = 30_000;
const YAWN_WINDOW_MS = 5 * 60_000;
const NOD_WINDOW_MS = 2 * 60_000;
const MAX_FRAME_DT_MS = 250;

export class DriverMetricsTracker {
  private lastFrameMs: number | null = null;
  private perclosSlices: TimeSlice[] = [];
  private distractSlices: TimeSlice[] = [];

  private closureStartMs: number | null = null;
  private completedClosures: ClosureRecord[] = [];

  private yawnStartMs: number | null = null;
  private yawnRecordedForEpisode = false;
  private yawnTimestamps: number[] = [];

  private nodStartMs: number | null = null;
  private nodPendingRecovery = false;
  private nodTimestamps: number[] = [];

  private noFaceStartMs: number | null = null;
  private noFaceWarnedDistracted = false;
  private noFaceWarnedDrowsy = false;

  private lookingAwayStartMs: number | null = null;
  private lookingAwayRecorded = false;

  reset(): void {
    this.lastFrameMs = null;
    this.perclosSlices = [];
    this.distractSlices = [];
    this.closureStartMs = null;
    this.completedClosures = [];
    this.yawnStartMs = null;
    this.yawnRecordedForEpisode = false;
    this.yawnTimestamps = [];
    this.nodStartMs = null;
    this.nodPendingRecovery = false;
    this.nodTimestamps = [];
    this.noFaceStartMs = null;
    this.noFaceWarnedDistracted = false;
    this.noFaceWarnedDrowsy = false;
    this.lookingAwayStartMs = null;
    this.lookingAwayRecorded = false;
  }

  /**
   * Called when browser tab becomes hidden so a suspension gap is not counted
   * as continuous eye closure or no-face duration.
   */
  handleVisibilityPause(): void {
    this.lastFrameMs = null;
    this.closureStartMs = null;
    this.yawnStartMs = null;
    this.nodStartMs = null;
    this.nodPendingRecovery = false;
    this.noFaceStartMs = null;
    this.lookingAwayStartMs = null;
  }

  update(input: FrameInput): TrackedCVMetrics {
    const {
      nowMs,
      faceDetected,
      avgEAR,
      mar,
      pitch,
      yaw,
      earClosedThreshold,
      baselinePitch,
      baselineYaw,
    } = input;

    const rawDt = this.lastFrameMs === null ? 33 : Math.max(0, nowMs - this.lastFrameMs);
    const dtMs = Math.min(rawDt, MAX_FRAME_DT_MS);
    this.lastFrameMs = nowMs;

    const newEvents: TrackedCVMetrics['newEvents'] = [];

    const pitchDelta = faceDetected ? pitch - baselinePitch : 0;
    const yawDelta = faceDetected ? yaw - baselineYaw : 0;

    // 1. No-face tracking (>= 3s distracted, >= 6s drowsy)
    let noFaceSeconds = 0;
    if (!faceDetected) {
      if (this.noFaceStartMs === null) {
        this.noFaceStartMs = nowMs;
      }
      noFaceSeconds = (nowMs - this.noFaceStartMs) / 1000;
      if (noFaceSeconds >= 3.0 && !this.noFaceWarnedDistracted) {
        this.noFaceWarnedDistracted = true;
        newEvents.push({ type: 'no_face', message: 'No face detected for 3+ seconds' });
      }
      if (noFaceSeconds >= 6.0 && !this.noFaceWarnedDrowsy) {
        this.noFaceWarnedDrowsy = true;
        newEvents.push({
          type: 'no_face',
          message: 'No face detected for 6+ seconds — drowsiness escalation',
        });
      }
    } else {
      this.noFaceStartMs = null;
      this.noFaceWarnedDistracted = false;
      this.noFaceWarnedDrowsy = false;
    }

    // 2. Eye closure & timestamp-weighted PERCLOS
    const eyesClosed = faceDetected && avgEAR < earClosedThreshold;
    if (faceDetected) {
      this.perclosSlices.push({ endMs: nowMs, dtMs, flagged: eyesClosed });
    }
    this.perclosSlices = this.perclosSlices.filter((s) => s.endMs >= nowMs - PERCLOS_WINDOW_MS);

    let perclosTotalMs = 0;
    let perclosClosedMs = 0;
    for (const s of this.perclosSlices) {
      perclosTotalMs += s.dtMs;
      if (s.flagged) perclosClosedMs += s.dtMs;
    }
    const perclos = perclosTotalMs > 0 ? perclosClosedMs / perclosTotalMs : 0;

    let currentClosureSeconds = 0;
    if (eyesClosed) {
      if (this.closureStartMs === null) {
        this.closureStartMs = nowMs;
      }
      currentClosureSeconds = (nowMs - this.closureStartMs) / 1000;
    } else if (this.closureStartMs !== null) {
      const durSec = (nowMs - this.closureStartMs) / 1000;
      if (durSec >= 0.1) {
        this.completedClosures.push({ endedAtMs: nowMs, durationSec: durSec });
      }
      this.closureStartMs = null;
    }

    this.completedClosures = this.completedClosures.filter(
      (c) => c.endedAtMs >= nowMs - CLOSURE_WINDOW_MS
    );

    let closureKind: ClosureKind = 'none';
    if (currentClosureSeconds >= 2.0) {
      closureKind = 'sleeping';
    } else if (currentClosureSeconds >= 1.0) {
      closureKind = 'long_closure';
    } else if (currentClosureSeconds >= 0.5) {
      closureKind = 'microsleep';
    } else if (currentClosureSeconds >= 0.1) {
      closureKind = 'blink';
    }

    const sleepingEyeOverride = currentClosureSeconds >= 2.0;

    // Average closure duration over last 30s (completed + ongoing)
    const closureDurations = this.completedClosures.map((c) => c.durationSec);
    if (currentClosureSeconds >= 0.1) {
      closureDurations.push(currentClosureSeconds);
    }
    const avgClosure30Seconds =
      closureDurations.length > 0
        ? closureDurations.reduce((acc, v) => acc + v, 0) / closureDurations.length
        : 0;

    // 3. Yawn detection: MAR > 0.6 continuously for >= 1.5s
    if (faceDetected && mar > 0.6) {
      if (this.yawnStartMs === null) {
        this.yawnStartMs = nowMs;
        this.yawnRecordedForEpisode = false;
      } else if (!this.yawnRecordedForEpisode && nowMs - this.yawnStartMs >= 1500) {
        this.yawnRecordedForEpisode = true;
        this.yawnTimestamps.push(nowMs);
        newEvents.push({ type: 'yawn', message: 'Prolonged yawn detected (MAR > 0.60)' });
      }
    } else {
      this.yawnStartMs = null;
      this.yawnRecordedForEpisode = false;
    }
    this.yawnTimestamps = this.yawnTimestamps.filter((t) => t >= nowMs - YAWN_WINDOW_MS);

    // 4. Head nod detection: pitchDelta > 15 deg for >= 1s, followed by recovery
    if (faceDetected) {
      if (pitchDelta > 15) {
        if (this.nodStartMs === null) {
          this.nodStartMs = nowMs;
        } else if (nowMs - this.nodStartMs >= 1000) {
          this.nodPendingRecovery = true;
        }
      } else if (this.nodPendingRecovery && pitchDelta <= 8) {
        this.nodTimestamps.push(nowMs);
        this.nodPendingRecovery = false;
        this.nodStartMs = null;
        newEvents.push({ type: 'head_nod', message: 'Head nod and recovery detected' });
      } else if (pitchDelta <= 10) {
        this.nodStartMs = null;
      }
    } else {
      this.nodStartMs = null;
      this.nodPendingRecovery = false;
    }
    this.nodTimestamps = this.nodTimestamps.filter((t) => t >= nowMs - NOD_WINDOW_MS);

    // 5. Looking away & vertical pitch direction distinction
    const isYawAway = faceDetected && Math.abs(yawDelta) > 30;
    const isLookingDown = faceDetected && pitchDelta > 15;
    const isLookingUp = faceDetected && pitchDelta < -15;
    const isLookingAway = isYawAway || isLookingDown || isLookingUp;

    let gazeDirection: TrackedCVMetrics['gazeDirection'] = 'forward';
    if (!faceDetected) {
      gazeDirection = 'no_face';
    } else if (isYawAway) {
      gazeDirection = yawDelta > 0 ? 'right' : 'left';
    } else if (isLookingDown) {
      gazeDirection = 'down';
    } else if (isLookingUp) {
      gazeDirection = 'up';
    }

    if (isYawAway) {
      if (this.lookingAwayStartMs === null) {
        this.lookingAwayStartMs = nowMs;
        this.lookingAwayRecorded = false;
      } else if (!this.lookingAwayRecorded && nowMs - this.lookingAwayStartMs >= 2000) {
        this.lookingAwayRecorded = true;
        newEvents.push({
          type: 'looking_away',
          message: `Driver looking ${yawDelta > 0 ? 'right' : 'left'} away from road`,
        });
      }
    } else {
      this.lookingAwayStartMs = null;
      this.lookingAwayRecorded = false;
    }

    // Distraction fraction over last 30s (looking away or no face)
    const distractedThisSlice = !faceDetected || isLookingAway;
    this.distractSlices.push({ endMs: nowMs, dtMs, flagged: distractedThisSlice });
    this.distractSlices = this.distractSlices.filter((s) => s.endMs >= nowMs - DISTRACT_WINDOW_MS);

    let distractTotalMs = 0;
    let distractFlaggedMs = 0;
    for (const s of this.distractSlices) {
      distractTotalMs += s.dtMs;
      if (s.flagged) distractFlaggedMs += s.dtMs;
    }
    const fractionLast30sLookingAwayOrNoFace =
      distractTotalMs > 0 ? distractFlaggedMs / distractTotalMs : 0;

    return {
      ear: avgEAR,
      mar,
      perclos,
      pitchDelta,
      yawDelta,
      eyesClosed,
      currentClosureSeconds,
      closureKind,
      sleepingEyeOverride,
      avgClosure30Seconds,
      yawnCountLast5min: this.yawnTimestamps.length,
      nodCountLast2min: this.nodTimestamps.length,
      fractionLast30sLookingAwayOrNoFace,
      isLookingAway,
      gazeDirection,
      noFaceSeconds,
      noFaceDistracted: noFaceSeconds >= 3.0,
      noFaceDrowsy: noFaceSeconds >= 6.0,
      newEvents,
    };
  }
}
