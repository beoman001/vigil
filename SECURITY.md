# VIGIL Security & Privacy Architecture

## Privacy Guarantees (On-Device Vision)
1. **Zero Media Upload**: MediaPipe Face Landmarker (`@mediapipe/tasks-vision`) executes strictly in-browser using local WASM assets (`/mediapipe/wasm`).
2. **No Camera Storage**: Supabase Storage is not used for camera footage or face images.
3. **Derived Numerics Only**: Only scalar telemetry (`ear`, `perclos`, `alertness`, `state`, `speed_kmh`, coordinates) is transmitted to `/api/telemetry` or stored in the offline queue.

## Authentication & Credential Hygiene
- **Driver IDs**: Generated atomically in PostgreSQL via `next_driver_id(company_id)` to prevent race-condition duplicates.
- **Temporary Passwords**: Cryptographically random 12-character passwords generated via `crypto.randomInt`, returned once at creation/reset, hashed by Supabase Auth, and never stored in plaintext or retrievable by administrators.
- **Mandatory First-Login Rotation**: Drivers created or reset by an administrator have `must_change_password = true` enforced in server components and API routes until rotated.
- **Persistent Rate Limiting**: Failed logins are tracked in `login_attempts` (5 attempts -> 15-minute lockout).

## Authorization, Multi-Tenancy & RLS
- **Row Level Security (RLS)** is enabled on every table (`companies`, `company_settings`, `company_driver_counters`, `profiles`, `trips`, `telemetry`, `events`, `lockout_history`, `driver_shifts`, `monthly_scores`, `audit_log`, `login_attempts`).
- **No Client Profile Mutation**: `profiles` denies client `UPDATE`/`INSERT`/`DELETE` so a driver cannot escalate their `role`, switch `company_id`, or clear `lockout_until`.
- **Service-Role Isolation**: `SUPABASE_SERVICE_ROLE_KEY` is strictly confined to server-side Route Handlers and scripts (`env.ts` throws if ever accessed in browser context).

## Transport, CSRF & Content Security Policy
- **Same-Origin Guard**: All state-changing API routes (`POST`, `PATCH`, `DELETE`) verify `Origin`/`Referer` against `Host`/`NEXT_PUBLIC_APP_URL`.
- **HTTP Security Headers** (`next.config.mjs`): Strict Content Security Policy, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and `Strict-Transport-Security`.

## Audit Logging & Data Retention
- **Immutable Audit Log**: All administrative actions (company registration, driver provisioning, password resets, activation toggles, lockout overrides, settings updates, score recomputation) are recorded in `audit_log`.
- **90-Day Telemetry Retention**: Enforced per company via `cleanup_expired_telemetry()` triggered by `/api/cron/retention` (`CRON_SECRET` protected).
