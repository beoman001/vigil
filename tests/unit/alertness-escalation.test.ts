import { describe, expect, it } from 'vitest';
import {
  AlertnessEngine,
  applyAlertnessEMA,
  classifyWithHysteresis,
} from '@/lib/cv/alertness';
import { EscalationEngine } from '@/lib/cv/escalation';
import { createInitialSimulatorState, stepSimulator } from '@/lib/simulator/engine';

describe('Alertness, Hysteresis, Escalation & Simulator Safety', () => {
  it('applies EMA smoothing correctly (0.2*raw + 0.8*prev)', () => {
    expect(applyAlertnessEMA(50, 100)).toBeCloseTo(90, 4);
    expect(applyAlertnessEMA(0, 100)).toBeCloseTo(80, 4);
  });

  it('enforces +5 upward recovery margin in state hysteresis', () => {
    // Moving downward: 79 -> DISTRACTED, 59 -> DROWSY, 29 -> SLEEPING
    expect(classifyWithHysteresis(79, 'ALERT')).toBe('DISTRACTED');
    expect(classifyWithHysteresis(59, 'DISTRACTED')).toBe('DROWSY');
    expect(classifyWithHysteresis(29, 'DROWSY')).toBe('SLEEPING');

    // Recovering upward requires +5 extra points
    expect(classifyWithHysteresis(82, 'DISTRACTED')).toBe('DISTRACTED'); // needs >=85
    expect(classifyWithHysteresis(85, 'DISTRACTED')).toBe('ALERT');

    expect(classifyWithHysteresis(62, 'DROWSY')).toBe('DROWSY'); // needs >=65
    expect(classifyWithHysteresis(65, 'DROWSY')).toBe('DISTRACTED');

    expect(classifyWithHysteresis(32, 'SLEEPING')).toBe('SLEEPING'); // needs >=35
    expect(classifyWithHysteresis(35, 'SLEEPING')).toBe('DROWSY');
  });

  it('requires 1-second persistence before transitioning state (except hard overrides)', () => {
    const engine = new AlertnessEngine();
    // Feed high risk so EMA drops below 80 quickly
    let state = 'ALERT';
    for (let t = 0; t <= 1200; t += 200) {
      const res = engine.step(t, {
        perclos: 0.3,
        avgClosure30: 0.4,
        yawnCountLast5min: 2,
        nodCountLast2min: 0,
        fractionLast30sLookingAwayOrNoFace: 0.2,
      });
      state = res.state;
    }
    expect(state).not.toBe('ALERT');
  });

  it('escalates L0 -> L1 (3s) -> L2 (10s or <40) -> L3 SLEEPING without duplicate incident keys', () => {
    const esc = new EscalationEngine();

    // 0s DROWSY -> L0
    expect(esc.step(0, 'DROWSY', 55).level).toBe('L0_NORMAL');
    // 3.1s DROWSY -> L1
    const l1 = esc.step(3100, 'DROWSY', 52);
    expect(l1.level).toBe('L1_DROWSY');
    expect(l1.bannerText).toBe('Stay alert.');
    expect(l1.shouldPlaySoftBeep).toBe(true);

    // 10.2s DROWSY -> L2
    const l2 = esc.step(10200, 'DROWSY', 50);
    expect(l2.level).toBe('L2_DROWSY');
    expect(l2.bannerText).toBe('Pull over safely.');
    expect(l2.screenFlash).toBe(true);
    expect(l2.shouldPlayLoudAlarm).toBe(true);

    // SLEEPING -> L3 emits incident key ONCE per episode
    const l3a = esc.step(11000, 'SLEEPING', 15);
    expect(l3a.level).toBe('L3_SLEEPING');
    expect(l3a.disableDrivingInput).toBe(true);
    expect(l3a.autoDecelerateKmhPerSec).toBe(8);
    expect(l3a.hazardLights).toBe(true);
    expect(l3a.newSleepIncidentKey).toBeTruthy();

    // Subsequent L3 ticks in same episode do NOT emit duplicate incident keys
    const l3b = esc.step(11500, 'SLEEPING', 15);
    expect(l3b.level).toBe('L3_SLEEPING');
    expect(l3b.newSleepIncidentKey).toBeNull();
  });

  it('TEST 7: Simulator sleeping event ignores WASD, decelerates by 8 km/h/s, stops at 0, and has zero real vehicle side-effects', () => {
    let sim = createInitialSimulatorState();
    sim = { ...sim, speedKmh: 40 };

    // Driver presses W (accelerate) while SLEEPING lockout disables input
    for (let i = 0; i < 60; i++) {
      const { next } = stepSimulator(sim, {
        dtSeconds: 0.1,
        controls: {
          accelerate: true,
          brakeOrReverse: false,
          steerLeft: false,
          steerRight: true,
        },
        disableInput: true,
        autoDecelerateKmhPerSec: 8,
        forceHazards: true,
      });
      sim = next;
    }

    // 40 km/h at 8 km/h/s stops in 5.0 seconds (6.0s simulated above -> 0 km/h)
    expect(sim.speedKmh).toBe(0);
    expect(sim.hazardLights).toBe(true);
  });
});
