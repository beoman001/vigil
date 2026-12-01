import { describe, expect, it } from 'vitest';
import {
  computeBothEAR,
  computeEAR,
  computeMAR,
  extractHeadPoseDegrees,
  LEFT_EYE_INDICES,
  type LandmarkPoint,
} from '@/lib/cv/landmarks';
import { CalibrationSession } from '@/lib/cv/calibration';
import { DriverMetricsTracker } from '@/lib/cv/metrics-tracker';
import { AlertnessEngine, computeAlertnessRisk } from '@/lib/cv/alertness';

function createBlankLandmarks(): LandmarkPoint[] {
  return Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
}

function setOpenEyes(lm: LandmarkPoint[], openAmount = 0.03) {
  // Left eye: [362, 385, 387, 263, 373, 380]
  lm[362] = { x: 0.3, y: 0.4 };
  lm[263] = { x: 0.4, y: 0.4 };
  lm[385] = { x: 0.33, y: 0.4 - openAmount / 2 };
  lm[380] = { x: 0.33, y: 0.4 + openAmount / 2 };
  lm[387] = { x: 0.37, y: 0.4 - openAmount / 2 };
  lm[373] = { x: 0.37, y: 0.4 + openAmount / 2 };

  // Right eye: [33, 160, 158, 133, 153, 144]
  lm[33] = { x: 0.6, y: 0.4 };
  lm[133] = { x: 0.7, y: 0.4 };
  lm[160] = { x: 0.63, y: 0.4 - openAmount / 2 };
  lm[144] = { x: 0.63, y: 0.4 + openAmount / 2 };
  lm[158] = { x: 0.67, y: 0.4 - openAmount / 2 };
  lm[153] = { x: 0.67, y: 0.4 + openAmount / 2 };
}

describe('Computer Vision Landmarks & Formulas', () => {
  it('computes EAR accurately for open vs closed eyes', () => {
    const lm = createBlankLandmarks();
    setOpenEyes(lm, 0.03); // width = 0.10, height = 0.03 -> EAR = (0.03 + 0.03) / (2 * 0.10) = 0.30
    const left = computeEAR(lm, LEFT_EYE_INDICES);
    expect(left).toBeCloseTo(0.3, 4);

    const both = computeBothEAR(lm);
    expect(both.avgEAR).toBeCloseTo(0.3, 4);

    setOpenEyes(lm, 0.005); // closed -> EAR = 0.05
    expect(computeBothEAR(lm).avgEAR).toBeCloseTo(0.05, 4);
  });

  it('computes MAR accurately for closed mouth vs yawning mouth', () => {
    const lm = createBlankLandmarks();
    lm[78] = { x: 0.45, y: 0.7 };
    lm[308] = { x: 0.55, y: 0.7 }; // width = 0.10
    lm[81] = { x: 0.48, y: 0.69 };
    lm[178] = { x: 0.48, y: 0.71 }; // d = 0.02
    lm[13] = { x: 0.5, y: 0.69 };
    lm[14] = { x: 0.5, y: 0.71 }; // d = 0.02
    lm[311] = { x: 0.52, y: 0.69 };
    lm[402] = { x: 0.52, y: 0.71 }; // d = 0.02

    // Closed mouth MAR = (0.02*3)/(3*0.10) = 0.20
    expect(computeMAR(lm)).toBeCloseTo(0.2, 4);

    // Yawning MAR > 0.6
    lm[81] = { x: 0.48, y: 0.66 };
    lm[178] = { x: 0.48, y: 0.74 };
    lm[13] = { x: 0.5, y: 0.66 };
    lm[14] = { x: 0.5, y: 0.74 };
    lm[311] = { x: 0.52, y: 0.66 };
    lm[402] = { x: 0.52, y: 0.74 };
    expect(computeMAR(lm)).toBeCloseTo(0.8, 4);
  });

  it('extracts head pitch, yaw, and roll from column-major transformation matrices', () => {
    // Pure pitch +20 deg around X-axis
    const rad = (20 * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    // Column-major 4x4 for Rx(20)
    const pitchMatrix = [
      1, 0, 0, 0,
      0, c, s, 0,
      0, -s, c, 0,
      0, 0, 0, 1,
    ];
    const pitchPose = extractHeadPoseDegrees(pitchMatrix);
    expect(pitchPose.pitch).toBeCloseTo(20, 2);
    expect(pitchPose.yaw).toBeCloseTo(0, 2);

    // Pure yaw +35 deg around Y-axis
    const yRad = (35 * Math.PI) / 180;
    const cy = Math.cos(yRad);
    const sy = Math.sin(yRad);
    const yawMatrix = [
      cy, 0, -sy, 0,
      0, 1, 0, 0,
      sy, 0, cy, 0,
      0, 0, 0, 1,
    ];
    const yawPose = extractHeadPoseDegrees(yawMatrix);
    expect(yawPose.yaw).toBeCloseTo(35, 2);
    expect(yawPose.pitch).toBeCloseTo(0, 2);
  });

  it('validates 10-second calibration and rejects invalid low-frame or closed-eye baselines', () => {
    const cal = new CalibrationSession();
    cal.start(0);
    // Feed 35 valid frames over 10 seconds
    for (let i = 1; i <= 35; i++) {
      cal.addSample(i * 300, {
        faceDetected: true,
        avgEAR: 0.30,
        pitch: 2,
        yaw: -1,
      });
    }
    const status = cal.getStatus();
    expect(status.phase).toBe('calibrated');
    expect(status.baseline?.baselineEAR).toBeCloseTo(0.3, 3);
    expect(status.baseline?.earClosedThreshold).toBeCloseTo(0.225, 3);

    // Closed eyes during calibration must fail explicitly
    const calFail = new CalibrationSession();
    calFail.start(0);
    for (let i = 1; i <= 35; i++) {
      calFail.addSample(i * 300, {
        faceDetected: true,
        avgEAR: 0.11,
        pitch: 0,
        yaw: 0,
      });
    }
    expect(calFail.getStatus().phase).toBe('failed');
    expect(calFail.getStatus().failureReason).toBeTruthy();
  });

  it('computes timestamp-weighted PERCLOS and classifies closure durations accurately', () => {
    const tracker = new DriverMetricsTracker();
    // 5 frames open (100ms each) + 5 frames closed (100ms each) => PERCLOS 0.50
    let t = 1000;
    for (let i = 0; i < 5; i++) {
      t += 100;
      tracker.update({
        nowMs: t,
        faceDetected: true,
        avgEAR: 0.3,
        mar: 0.2,
        pitch: 0,
        yaw: 0,
        earClosedThreshold: 0.21,
        baselinePitch: 0,
        baselineYaw: 0,
      });
    }
    let last = tracker.update({
      nowMs: t,
      faceDetected: true,
      avgEAR: 0.3,
      mar: 0.2,
      pitch: 0,
      yaw: 0,
      earClosedThreshold: 0.21,
      baselinePitch: 0,
      baselineYaw: 0,
    });
    for (let i = 0; i < 6; i++) {
      t += 100;
      last = tracker.update({
        nowMs: t,
        faceDetected: true,
        avgEAR: 0.12,
        mar: 0.2,
        pitch: 0,
        yaw: 0,
        earClosedThreshold: 0.21,
        baselinePitch: 0,
        baselineYaw: 0,
      });
    }
    expect(last.closureKind).toBe('microsleep');
    expect(last.perclos).toBeGreaterThan(0.45);
  });

  it('TEST 1: Eyes closed for 2.1 seconds must trigger SLEEPING', () => {
    const tracker = new DriverMetricsTracker();
    const alertness = new AlertnessEngine();

    let t = 0;
    let state = alertness.getState();
    for (let step = 0; step <= 22; step++) {
      t = step * 100; // 0..2200ms
      const m = tracker.update({
        nowMs: t,
        faceDetected: true,
        avgEAR: 0.11,
        mar: 0.2,
        pitch: 0,
        yaw: 0,
        earClosedThreshold: 0.21,
        baselinePitch: 0,
        baselineYaw: 0,
      });
      const res = alertness.step(t, {
        perclos: m.perclos,
        avgClosure30: m.avgClosure30Seconds,
        yawnCountLast5min: m.yawnCountLast5min,
        nodCountLast2min: m.nodCountLast2min,
        fractionLast30sLookingAwayOrNoFace: m.fractionLast30sLookingAwayOrNoFace,
        sleepingEyeOverride: m.sleepingEyeOverride,
      });
      state = res.state;
    }

    expect(state).toBe('SLEEPING');
  });

  it('TEST 2: Three yawns in five minutes must increase calculated risk', () => {
    const tracker = new DriverMetricsTracker();
    let t = 1000;

    const baselineRisk = computeAlertnessRisk({
      perclos: 0,
      avgClosure30: 0,
      yawnCountLast5min: 0,
      nodCountLast2min: 0,
      fractionLast30sLookingAwayOrNoFace: 0,
    }).risk;

    // Simulate 3 distinct yawns (MAR > 0.6 for 1.6s each)
    for (let y = 0; y < 3; y++) {
      for (let s = 0; s <= 16; s++) {
        t += 100;
        tracker.update({
          nowMs: t,
          faceDetected: true,
          avgEAR: 0.3,
          mar: 0.72,
          pitch: 0,
          yaw: 0,
          earClosedThreshold: 0.21,
          baselinePitch: 0,
          baselineYaw: 0,
        });
      }
      // Close mouth between yawns
      t += 200;
      tracker.update({
        nowMs: t,
        faceDetected: true,
        avgEAR: 0.3,
        mar: 0.2,
        pitch: 0,
        yaw: 0,
        earClosedThreshold: 0.21,
        baselinePitch: 0,
        baselineYaw: 0,
      });
    }

    const finalMetrics = tracker.update({
      nowMs: t + 100,
      faceDetected: true,
      avgEAR: 0.3,
      mar: 0.2,
      pitch: 0,
      yaw: 0,
      earClosedThreshold: 0.21,
      baselinePitch: 0,
      baselineYaw: 0,
    });

    expect(finalMetrics.yawnCountLast5min).toBe(3);
    const yawnRisk = computeAlertnessRisk({
      perclos: 0,
      avgClosure30: 0,
      yawnCountLast5min: finalMetrics.yawnCountLast5min,
      nodCountLast2min: 0,
      fractionLast30sLookingAwayOrNoFace: 0,
    }).risk;

    expect(yawnRisk).toBeGreaterThan(baselineRisk);
    expect(yawnRisk).toBeCloseTo(0.15, 3);
  });

  it('detects head nod (>15 deg for >=1s followed by recovery) and distinguishes looking up vs down', () => {
    const tracker = new DriverMetricsTracker();
    let t = 0;

    // Looking down > 15 deg for 1.2s
    for (let i = 0; i <= 12; i++) {
      t += 100;
      const m = tracker.update({
        nowMs: t,
        faceDetected: true,
        avgEAR: 0.3,
        mar: 0.2,
        pitch: 18,
        yaw: 0,
        earClosedThreshold: 0.21,
        baselinePitch: 0,
        baselineYaw: 0,
      });
      expect(m.gazeDirection).toBe('down');
    }

    // Recovery back to 2 deg
    const recovered = tracker.update({
      nowMs: t + 100,
      faceDetected: true,
      avgEAR: 0.3,
      mar: 0.2,
      pitch: 2,
      yaw: 0,
      earClosedThreshold: 0.21,
      baselinePitch: 0,
      baselineYaw: 0,
    });
    expect(recovered.nodCountLast2min).toBe(1);

    // Looking up < -15 deg
    const up = tracker.update({
      nowMs: t + 200,
      faceDetected: true,
      avgEAR: 0.3,
      mar: 0.2,
      pitch: -20,
      yaw: 0,
      earClosedThreshold: 0.21,
      baselinePitch: 0,
      baselineYaw: 0,
    });
    expect(up.gazeDirection).toBe('up');
  });
});
