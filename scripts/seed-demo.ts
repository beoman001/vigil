/**
 * VIGIL Optional Demo Environment Seed Script
 *
 * Usage:
 *   npm run seed:demo
 *
 * Safety guards:
 * - Refuses to execute when NODE_ENV === 'production' unless ALLOW_DEMO_SEED=true.
 * - Flags the seeded company with is_demo = true so demo data never mixes with real fleets.
 */

import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { generateTemporaryPassword, driverIdToAuthEmail } from '../src/lib/auth/security';
import { calculateTripPoints } from '../src/lib/scoring/points';
import { recomputeDriverMonthlyScore, getMonthKey } from '../src/lib/scoring/recompute-driver-month';

// Load .env.local if present when run via tsx CLI
const envLocalPath = path.resolve(process.cwd(), '.env.local');
if (fs.existsSync(envLocalPath)) {
  const lines = fs.readFileSync(envLocalPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx > 0) {
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim();
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  }
}

if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_SEED !== 'true') {
  console.error('REFUSED: Demo seed script must not run against production.');
  process.exit(1);
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceKey) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment.');
  process.exit(1);
}

const admin = createClient(supabaseUrl, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const DEMO_PROFILES = [
  { name: 'Marcus Chen', profile: 'gold', baseAlertness: 95, sleepRate: 0, speedBias: 68 },
  { name: 'Elena Rostova', profile: 'gold', baseAlertness: 93, sleepRate: 0, speedBias: 70 },
  { name: 'David Okafor', profile: 'silver', baseAlertness: 86, sleepRate: 0, speedBias: 75 },
  { name: 'Sofia Alvarez', profile: 'silver', baseAlertness: 84, sleepRate: 0.04, speedBias: 74 },
  { name: 'Liam Patel', profile: 'standard', baseAlertness: 78, sleepRate: 0.06, speedBias: 79 },
  { name: 'Hannah Kim', profile: 'standard', baseAlertness: 75, sleepRate: 0.08, speedBias: 77 },
  { name: 'Noah Brooks', profile: 'coaching', baseAlertness: 64, sleepRate: 0.14, speedBias: 84 },
  { name: 'Chloe Dubois', profile: 'coaching', baseAlertness: 61, sleepRate: 0.16, speedBias: 86 },
  { name: 'Tariq Hassan', profile: 'review', baseAlertness: 52, sleepRate: 0.28, speedBias: 90 },
  { name: 'Lucas Meyer', profile: 'insufficient', baseAlertness: 88, sleepRate: 0, speedBias: 72 },
] as const;

async function main() {
  console.log('Seeding VIGIL Demo Fleet (DEMO DATA)...');

  // 1. Ensure Demo Company exists
  let { data: company } = await admin
    .from('companies')
    .select('*')
    .eq('slug', 'vigil-demo-fleet')
    .maybeSingle();

  if (!company) {
    const { data: created, error } = await admin
      .from('companies')
      .insert({
        name: 'VIGIL Demo Fleet',
        slug: 'vigil-demo-fleet',
        is_demo: true,
      })
      .select('*')
      .single();
    if (error || !created) throw new Error(error?.message || 'Failed to create demo company');
    company = created;

    await Promise.all([
      admin.from('company_settings').insert({ company_id: company.id }),
      admin.from('company_driver_counters').insert({ company_id: company.id, last_seq: 0 }),
    ]);
  }

  // 2. Ensure Demo Admin exists
  const adminEmail = 'admin@demo.com';
  const adminPassword = process.env.DEMO_ADMIN_PASSWORD || 'Demo@12345';
  const { data: existingAdminProfile } = await admin
    .from('profiles')
    .select('id')
    .eq('company_id', company.id)
    .eq('role', 'admin')
    .maybeSingle();

  if (!existingAdminProfile) {
    const { data: authAdmin, error: authErr } = await admin.auth.admin.createUser({
      email: adminEmail,
      password: adminPassword,
      email_confirm: true,
      user_metadata: { full_name: 'Demo Fleet Admin', role: 'admin' },
    });
    if (authErr || !authAdmin.user) {
      throw new Error(authErr?.message || 'Failed to create demo admin auth user');
    }

    await admin.from('profiles').insert({
      id: authAdmin.user.id,
      company_id: company.id,
      role: 'admin',
      full_name: 'Demo Fleet Admin',
      email: adminEmail,
      must_change_password: false,
      is_active: true,
    });
  }

  console.log(`Demo Admin: ${adminEmail}`);

  // 3. Create 10 Demo Drivers + 30 Days of Simulated Trips/Telemetry/Events
  const now = Date.now();
  const baseLat = 37.7749;
  const baseLng = -122.4194;

  for (let i = 0; i < DEMO_PROFILES.length; i++) {
    const spec = DEMO_PROFILES[i];
    const { data: existingDriver } = await admin
      .from('profiles')
      .select('id, driver_id')
      .eq('company_id', company.id)
      .eq('full_name', spec.name)
      .maybeSingle();

    let driverUuid = existingDriver?.id;
    let driverCode = existingDriver?.driver_id;

    if (!driverUuid) {
      const { data: nextId } = await admin.rpc('next_driver_id', { p_company_id: company.id });
      driverCode = String(nextId);
      const tempPw = generateTemporaryPassword(12);
      const authEmail = driverIdToAuthEmail(driverCode);

      const { data: authDrv, error: drvErr } = await admin.auth.admin.createUser({
        email: authEmail,
        password: tempPw,
        email_confirm: true,
        user_metadata: { full_name: spec.name, role: 'driver', driver_id: driverCode },
      });
      if (drvErr || !authDrv.user) throw new Error(drvErr?.message || 'Driver auth error');

      driverUuid = authDrv.user.id;
      await admin.from('profiles').insert({
        id: driverUuid,
        company_id: company.id,
        role: 'driver',
        full_name: spec.name,
        email: authEmail,
        driver_id: driverCode,
        must_change_password: true,
        is_active: true,
        last_seen_at: new Date(now - i * 120_000).toISOString(),
      });

      console.log(`Created Demo Driver ${driverCode} (${spec.name}) — one-time temp password generated`);
    }

    const { count: existingTripCount } = await admin
      .from('trips')
      .select('id', { count: 'exact', head: true })
      .eq('driver_id', driverUuid!);

    const tripDays = spec.profile === 'insufficient' ? 4 : 24;
    if ((existingTripCount ?? 0) === 0) {
      for (let day = tripDays - 1; day >= 0; day--) {
      const startedMs = now - day * 24 * 3600 * 1000 + i * 1800 * 1000;
      const durationSec = spec.profile === 'insufficient' ? 1800 : 3600 + ((day + i) % 3) * 900;
      const endedMs = startedMs + durationSec * 1000;

      const sleepEvents = Math.random() < spec.sleepRate ? 1 : 0;
      const drowsySec = sleepEvents > 0 ? 180 : spec.baseAlertness < 70 ? 240 : 0;
      const distractedSec = spec.baseAlertness < 80 ? 300 : 60;
      const alertSec = Math.max(0, durationSec - drowsySec - distractedSec);
      const speedingSec = spec.speedBias > 80 ? 420 : 0;
      const harshBrakes = spec.speedBias > 82 ? 2 : 0;

      const pts = calculateTripPoints({
        durationSeconds: durationSec,
        alertSeconds: alertSec,
        distractedSeconds: distractedSec,
        drowsySeconds: drowsySec,
        speedingSeconds: speedingSec,
        sleepEvents,
        harshBrakes,
      });

      const startLat = baseLat + (i - 5) * 0.015;
      const startLng = baseLng + (day % 5) * 0.012;
      const endLat = startLat + 0.04;
      const endLng = startLng + 0.05;

      const { data: trip } = await admin
        .from('trips')
        .insert({
          company_id: company.id,
          driver_id: driverUuid,
          mode: 'simulator',
          status: 'completed',
          started_at: new Date(startedMs).toISOString(),
          ended_at: new Date(endedMs).toISOString(),
          distance_km: Math.round((durationSec / 3600) * spec.speedBias * 100) / 100,
          max_speed_kmh: spec.speedBias + 12,
          avg_speed_kmh: spec.speedBias,
          avg_alertness: spec.baseAlertness,
          alert_seconds: alertSec,
          distracted_seconds: distractedSec,
          drowsy_seconds: drowsySec,
          sleeping_seconds: sleepEvents * 10,
          speeding_seconds: speedingSec,
          sleep_events_count: sleepEvents,
          harsh_brakes_count: harshBrakes,
          points_earned: pts.points,
          clean_trip_bonus: pts.cleanTripBonus,
          start_lat: startLat,
          start_lng: startLng,
          end_lat: endLat,
          end_lng: endLng,
          is_simulated_coords: true,
        })
        .select('id')
        .single();

      if (trip) {
        // Insert 6 historical route waypoints per trip
        const telemetryRows = Array.from({ length: 6 }, (_, stepIdx) => {
          const frac = stepIdx / 5;
          const state =
            sleepEvents > 0 && stepIdx === 4
              ? 'SLEEPING'
              : drowsySec > 0 && stepIdx === 3
                ? 'DROWSY'
                : 'ALERT';
          return {
            company_id: company.id,
            trip_id: trip.id,
            driver_id: driverUuid,
            idempotency_key: `demo-${trip.id}-${stepIdx}`,
            recorded_at: new Date(startedMs + Math.round(frac * durationSec * 1000)).toISOString(),
            state,
            alertness: state === 'SLEEPING' ? 22 : state === 'DROWSY' ? 48 : spec.baseAlertness,
            speed_kmh: spec.speedBias + (stepIdx % 2 === 0 ? 4 : -3),
            latitude: startLat + (endLat - startLat) * frac,
            longitude: startLng + (endLng - startLng) * frac,
            is_simulated: true,
            ear: state === 'SLEEPING' ? 0.14 : 0.29,
            perclos: state === 'SLEEPING' ? 0.42 : 0.05,
          };
        });

        await admin.from('telemetry').upsert(telemetryRows, {
          onConflict: 'trip_id,idempotency_key',
          ignoreDuplicates: true,
        });

        if (sleepEvents > 0) {
          await admin.from('events').insert({
            company_id: company.id,
            trip_id: trip.id,
            driver_id: driverUuid,
            event_type: 'sleep_l3',
            severity: 'critical',
            message: `[DEMO DATA] L3 sleeping episode detected for ${driverCode}`,
            created_at: new Date(endedMs - 300_000).toISOString(),
          });
        }
      }

        await admin.from('driver_shifts').insert({
          company_id: company.id,
          driver_id: driverUuid,
          started_at: new Date(startedMs).toISOString(),
          ended_at: new Date(endedMs).toISOString(),
          driving_seconds: durationSec,
          rest_hours_since_prev: spec.profile === 'review' ? 6.5 : 10.5,
        });
      }
    }

    const currDate = new Date();
    const prevMonthDate = new Date(Date.UTC(currDate.getUTCFullYear(), currDate.getUTCMonth() - 1, 1));
    await recomputeDriverMonthlyScore(admin, company.id, driverUuid!, getMonthKey(prevMonthDate));
    await recomputeDriverMonthlyScore(admin, company.id, driverUuid!, getMonthKey(currDate));
  }

  console.log('Demo seed completed cleanly.');
}

main().catch((err) => {
  console.error('Demo seed failed:', err);
  process.exit(1);
});
