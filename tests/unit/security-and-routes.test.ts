import { describe, expect, it, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  generateTemporaryPassword,
  verifySameOrigin,
  driverIdToAuthEmail,
} from '@/lib/auth/security';
import { isProfileLocked } from '@/lib/auth/session';
import { OfflineTelemetryQueue } from '@/lib/telemetry/offline-queue';
import type { TelemetryPoint } from '@/types/domain';

describe('Security, Offline Queue & Route Isolation', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('generates cryptographically random 12-char temporary passwords with required character classes', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const pw = generateTemporaryPassword(12);
      expect(pw).toHaveLength(12);
      expect(/[A-Z]/.test(pw)).toBe(true);
      expect(/[a-z]/.test(pw)).toBe(true);
      expect(/[0-9]/.test(pw)).toBe(true);
      expect(/[^A-Za-z0-9]/.test(pw)).toBe(true);
      seen.add(pw);
    }
    expect(seen.size).toBe(20);
    expect(driverIdToAuthEmail('VGL-0001')).toMatch(/^vgl-0001@/);
  });

  it('enforces same-origin CSRF checks on state-changing requests', () => {
    const validReq = new Request('https://vigil.example.com/api/trips/start', {
      method: 'POST',
      headers: {
        host: 'vigil.example.com',
        origin: 'https://vigil.example.com',
      },
    });
    expect(verifySameOrigin(validReq)).toBe(true);

    const crossOriginReq = new Request('https://vigil.example.com/api/trips/start', {
      method: 'POST',
      headers: {
        host: 'vigil.example.com',
        origin: 'https://evil.attacker.com',
      },
    });
    expect(verifySameOrigin(crossOriginReq)).toBe(false);
  });

  it('TEST 3: Enforces server-side lockout timestamps across refreshes', () => {
    const future = new Date(Date.now() + 15 * 60_000).toISOString();
    const past = new Date(Date.now() - 60_000).toISOString();
    expect(isProfileLocked(future)).toBe(true);
    expect(isProfileLocked(past)).toBe(false);
    expect(isProfileLocked(null)).toBe(false);
  });

  it('TEST 9: Network interruption does not silently lose queued telemetry', async () => {
    const mem = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mem.set(k, v);
      },
      removeItem: (k: string) => {
        mem.delete(k);
      },
    };

    const queue = new OfflineTelemetryQueue(mockStorage);
    const pt: TelemetryPoint = {
      trip_id: '11111111-1111-4111-8111-111111111111',
      idempotency_key: 'trip-1-seq-1',
      recorded_at: new Date().toISOString(),
      state: 'ALERT',
      alertness: 92,
      speed_kmh: 64,
      latitude: 37.77,
      longitude: -122.41,
      is_simulated: true,
      ear: 0.29,
      perclos: 0.02,
    };
    queue.enqueue(pt);
    expect(queue.size()).toBe(1);

    // Simulate network failure -> telemetry remains queued
    const failRes = await queue.flush(async () => false);
    expect(failRes.sentCount).toBe(0);
    expect(failRes.remainingCount).toBe(1);
    expect(queue.size()).toBe(1);

    // Network recovers -> telemetry flushes cleanly
    const okRes = await queue.flush(async (items) => {
      expect(items).toHaveLength(1);
      expect(items[0].idempotency_key).toBe('trip-1-seq-1');
      return true;
    });
    expect(okRes.sentCount).toBe(1);
    expect(okRes.remainingCount).toBe(0);
    expect(queue.size()).toBe(0);
  });

  it('TEST 4, 5, 6: SQL RLS migration & API source enforce strict isolation, no password retrieval, and no role/company self-escalation', () => {
    const sqlPath = path.resolve(
      __dirname,
      '../../supabase/migrations/20261130000001_initial_schema.sql'
    );
    const sql = fs.readFileSync(sqlPath, 'utf8');

    // RLS enabled on all core tables
    expect(sql).toContain('alter table public.profiles enable row level security;');
    expect(sql).toContain('alter table public.trips enable row level security;');
    expect(sql).toContain('alter table public.telemetry enable row level security;');
    expect(sql).toContain('alter table public.events enable row level security;');
    expect(sql).toContain('alter table public.audit_log enable row level security;');

    // Profiles only allows SELECT; no client UPDATE policy so drivers cannot mutate role/company_id/lockout_until
    expect(sql).not.toMatch(/create policy .* on public\.profiles\s+for update/i);

    // Atomic next_driver_id function exists
    expect(sql).toContain('create or replace function public.next_driver_id');

    // Verify GET /api/admin/drivers does not select or return any password field
    const driversRoute = fs.readFileSync(
      path.resolve(__dirname, '../../src/app/api/admin/drivers/route.ts'),
      'utf8'
    );
    expect(driversRoute).not.toContain('password_hash');
    expect(driversRoute).toContain("rpc('next_driver_id'");
  });

  it('TEST 10: Concurrent driver creation requests receive distinct atomic Driver IDs', async () => {
    let seq = 0;
    const mockAdmin = {
      rpc: vi.fn(async () => {
        seq += 1;
        return { data: `VGL-${String(seq).padStart(4, '0')}`, error: null };
      }),
      auth: {
        admin: {
          createUser: vi.fn(async ({ email }: { email: string }) => ({
            data: { user: { id: `user-${email}` } },
            error: null,
          })),
          deleteUser: vi.fn(),
        },
      },
      from: vi.fn((table: string) => {
        if (table === 'profiles') {
          return {
            insert: vi.fn((row: Record<string, unknown>) => ({
              select: vi.fn(() => ({
                single: vi.fn(async () => ({ data: row, error: null })),
              })),
            })),
          };
        }
        return {
          insert: vi.fn(async () => ({ error: null })),
        };
      }),
    };

    vi.doMock('@/lib/supabase/admin', () => ({
      createSupabaseAdminClient: () => mockAdmin,
    }));
    vi.doMock('@/lib/auth/session', () => ({
      requireAdmin: async () => ({
        ok: true,
        ctx: {
          userId: 'admin-1',
          company: { id: 'comp-1', name: 'Test Fleet', slug: 'test', is_demo: false, created_at: '' },
          profile: { id: 'admin-1', role: 'admin', is_active: true },
        },
      }),
    }));

    const { POST } = await import('@/app/api/admin/drivers/route');

    const makeReq = (name: string) =>
      new Request('http://localhost:3000/api/admin/drivers', {
        method: 'POST',
        headers: {
          host: 'localhost:3000',
          origin: 'http://localhost:3000',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ fullName: name }),
      });

    const [res1, res2] = await Promise.all([
      POST(makeReq('Driver One')),
      POST(makeReq('Driver Two')),
    ]);

    expect(res1.status).toBe(201);
    expect(res2.status).toBe(201);

    const body1 = await res1.json();
    const body2 = await res2.json();

    expect(body1.driver.driver_id).not.toBe(body2.driver.driver_id);
    expect(body1.temporaryPassword).toHaveLength(12);
    expect(body2.temporaryPassword).toHaveLength(12);
  });

  it('rejects trip start with 423 when driver has an active server lockout', async () => {
    vi.resetModules();
    vi.doMock('@/lib/supabase/admin', () => ({
      createSupabaseAdminClient: () => ({}),
    }));
    vi.doMock('@/lib/auth/session', () => ({
      requireDriver: async () => ({
        ok: true,
        ctx: {
          userId: 'drv-1',
          isLockedOut: true,
          company: { id: 'comp-1' },
          profile: {
            id: 'drv-1',
            role: 'driver',
            is_active: true,
            lockout_until: new Date(Date.now() + 1800_000).toISOString(),
          },
        },
      }),
    }));

    const { POST } = await import('@/app/api/trips/start/route');
    const req = new Request('http://localhost:3000/api/trips/start', {
      method: 'POST',
      headers: {
        host: 'localhost:3000',
        origin: 'http://localhost:3000',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ mode: 'simulator' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(423);
  });

  it('prevents a driver from submitting telemetry for another driver trip (403)', async () => {
    vi.resetModules();
    const mockAdmin = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          in: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(async () => ({ data: [], error: null })),
            })),
          })),
        })),
      })),
    };

    vi.doMock('@/lib/supabase/admin', () => ({
      createSupabaseAdminClient: () => mockAdmin,
    }));
    vi.doMock('@/lib/auth/session', () => ({
      requireDriver: async () => ({
        ok: true,
        ctx: {
          userId: 'drv-1',
          isLockedOut: false,
          company: { id: 'comp-1' },
          profile: { id: 'drv-1', role: 'driver', is_active: true },
        },
      }),
    }));

    const { POST } = await import('@/app/api/telemetry/route');
    const req = new Request('http://localhost:3000/api/telemetry', {
      method: 'POST',
      headers: {
        host: 'localhost:3000',
        origin: 'http://localhost:3000',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        items: [
          {
            trip_id: '22222222-2222-4222-8222-222222222222',
            idempotency_key: 'foreign-trip-key-1',
            recorded_at: new Date().toISOString(),
            state: 'ALERT',
            alertness: 95,
            speed_kmh: 55,
            latitude: 37.77,
            longitude: -122.41,
            is_simulated: true,
            ear: 0.3,
            perclos: 0.01,
          },
        ],
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(403);
  });
});
