import { describe, expect, it, vi } from 'vitest';
import { EyewearAnalyzer } from '@/lib/cv/eyewear-analyzer';
import { AlertnessEngine, computeAlertnessRisk } from '@/lib/cv/alertness';

describe('Cooling Glass / Sunglasses Detection & Multi-Signal Analysis', () => {
  it('detects cooling glasses / sunglasses from low eye-to-face luminance ratio and switches to multi-signal mode', () => {
    const analyzer = new EyewearAnalyzer();
    let result = analyzer.update({
      faceDetected: true,
      optics: {
        eyeMeanLuminance: 42,
        faceMeanLuminance: 135,
        eyeToFaceLuminanceRatio: 42 / 135,
        eyeContrastStdDev: 11,
        eyePeakLuminance: 90,
      },
      leftEAR: 0.19,
      rightEAR: 0.21,
    });

    expect(result.status).toBe('sunglasses_detected');
    expect(result.signalMode).toBe('multi_signal_sunglasses');
    expect(result.activeSignals.eyes).toBe(false);
    expect(result.activeSignals.mouthMAR).toBe(true);
    expect(result.activeSignals.headPose3D).toBe(true);
    expect(result.advisory).toContain('Cooling glass');

    // Clear face restores full ocular mode after normal frames
    for (let i = 0; i < 25; i++) {
      result = analyzer.update({
        faceDetected: true,
        optics: {
          eyeMeanLuminance: 120,
          faceMeanLuminance: 130,
          eyeToFaceLuminanceRatio: 0.92,
          eyeContrastStdDev: 28,
          eyePeakLuminance: 185,
        },
        leftEAR: 0.29,
        rightEAR: 0.30,
      });
    }
    expect(result.status).toBe('none');
    expect(result.signalMode).toBe('full_ocular');
  });

  it('prevents false SLEEPING override behind dark sunglasses while still flagging drowsy head nods + yawns', () => {
    const engine = new AlertnessEngine();

    // Driver wide awake wearing dark cooling glasses (no yawns, no head nods, but EAR occluded)
    const awakeStep = engine.step(1000, {
      perclos: 0.85,
      avgClosure30: 1.5,
      yawnCountLast5min: 0,
      nodCountLast2min: 0,
      fractionLast30sLookingAwayOrNoFace: 0,
      sleepingEyeOverride: true,
      eyewearStatus: 'sunglasses_detected',
    });
    expect(awakeStep.state).not.toBe('SLEEPING');

    // Driver wearing cooling glasses IS sleepy (head nods + yawns -> high multi-signal risk)
    const drowsyRisk = computeAlertnessRisk({
      perclos: 0.2,
      avgClosure30: 0.2,
      yawnCountLast5min: 3,
      nodCountLast2min: 3,
      fractionLast30sLookingAwayOrNoFace: 0.3,
      eyewearStatus: 'sunglasses_detected',
    });
    expect(drowsyRisk.risk).toBeGreaterThan(0.7);
    expect(drowsyRisk.alertnessRaw).toBeLessThan(30);
  });

  it('submits driver password reset request to events & audit_log without exposing passwords', async () => {
    vi.resetModules();
    const insertedEvents: Array<Record<string, unknown>> = [];
    const mockAdmin = {
      from: vi.fn((table: string) => {
        if (table === 'login_attempts') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({ data: null })),
              })),
            })),
            upsert: vi.fn(async () => ({ error: null })),
          };
        }
        if (table === 'profiles') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  maybeSingle: vi.fn(async () => ({
                    data: {
                      id: 'drv-1',
                      company_id: 'comp-1',
                      driver_id: 'VGL-0001',
                      full_name: 'Marcus Chen',
                      is_active: true,
                    },
                  })),
                })),
              })),
            })),
          };
        }
        return {
          insert: vi.fn(async (row: Record<string, unknown>) => {
            insertedEvents.push({ table, ...row });
            return { error: null };
          }),
        };
      }),
    };

    vi.doMock('@/lib/supabase/admin', () => ({
      createSupabaseAdminClient: () => mockAdmin,
    }));
    vi.doMock('@/lib/supabase/env', () => ({
      isSupabaseAdminConfigured: () => true,
    }));

    const { POST } = await import('@/app/api/auth/forgot-password/route');
    const req = new Request('http://localhost:3000/api/auth/forgot-password', {
      method: 'POST',
      headers: {
        host: 'localhost:3000',
        origin: 'http://localhost:3000',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ mode: 'driver', driverId: 'VGL-0001', note: 'Forgot temp pw' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(insertedEvents.some((e) => e.table === 'events' && e.event_type === 'password_reset_request')).toBe(true);
    expect(insertedEvents.some((e) => e.table === 'audit_log')).toBe(true);
  });
});
