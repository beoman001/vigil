# VIGIL — System Architecture & Engineering Review

> **"See the risk. Prevent the danger. Protect every journey."**

## 1. Product Scope & Safety Boundaries
VIGIL is an advisory driver safety monitoring and fleet management platform.
- **No Real Vehicle Control**: Simulator Mode renders a 2D vehicle on an HTML5 Canvas driven by WASD. GPS Trip Mode uses explicitly authorized browser Geolocation (`navigator.geolocation.watchPosition`). Neither mode communicates with vehicle electronics, CAN bus, or braking actuators.
- **Advisory Only**: Visual and audio alerts are driver-support advisories, not a certified medical diagnostic system or a substitute for regulated rest policies.
- **Privacy by Design**: All MediaPipe Face Landmarker inference runs 100% locally in the driver's browser. Raw camera frames, images, facial landmarks, and transformation matrices are **never** uploaded, persisted in `localStorage`, or stored in Supabase Storage. Only derived scalar metrics (`ear`, `perclos`, `alertness`, `state`, `speed`, coordinates) are transmitted.

---

## 2. Critical Design Review & Architectural Improvements

During pre-implementation review, the following risks were identified and addressed in the architecture:

| Risk / Gap | Resolution in VIGIL |
|---|---|
| **Race conditions in Driver ID generation (`VGL-0001`)** | Dedicated `company_driver_counters` table with an atomic PostgreSQL function `next_driver_id(p_company_id)` using `INSERT ... ON CONFLICT DO UPDATE SET last_seq = company_driver_counters.last_seq + 1 RETURNING last_seq`. Two simultaneous requests can never emit duplicate IDs. |
| **Partial failures during Company + Admin registration** | `POST /api/auth/register` creates the Supabase Auth user first, then runs transactional DB setup (`companies`, `profiles`, `company_settings`, `company_driver_counters`, `audit_log`). On any DB failure, the Auth user is rolled back via `supabaseAdmin.auth.admin.deleteUser()`. |
| **In-memory rate limiting resets on serverless cold starts** | Persistent `login_attempts` table in PostgreSQL keyed by `(identifier_hash, ip_hash)`. Tracks consecutive failures; 5 failures enforce a server-side 15-minute lockout (`locked_until > NOW()`). |
| **Client-bypassable sleeping lockouts** | `profiles.lockout_until` is written via atomic RPC using PostgreSQL `NOW()` and enforced in SSR, `/api/trips/start`, `/api/telemetry`, and `/api/auth/driver-login`. Refreshing or re-logging in cannot bypass an active lockout. Only an authenticated admin of the same company can override it (with mandatory audit log entry). |
| **Privilege escalation via profile updates** | RLS prevents users from updating `role`, `company_id`, `driver_id`, `is_active`, or `lockout_until`. Only server-side Route Handlers using `SUPABASE_SERVICE_ROLE_KEY` perform administrative mutations after verifying session role and company match. |
| **Duplicate active trips & telemetry on retries** | Partial unique index `idx_unique_active_trip_per_driver` on `trips(driver_id) WHERE status = 'active'`. Telemetry uses `(trip_id, idempotency_key)` unique constraint so offline queue replays are idempotent. |
| **Duplicate sleep events & lockouts during one incident** | Client escalation engine tracks an `incidentId` per L3 episode; server RPC `record_sleep_incident` enforces unique `(trip_id, incident_key)` and skips creating a duplicate lockout if an active lockout for that incident already exists. |
| **Browser tab suspension skewing PERCLOS** | PERCLOS uses a 60-second sliding window with timestamp-weighted frame durations, clamping per-frame `dt` to `<= 250ms` and pausing/resetting frame accumulation on `visibilitychange` (`document.hidden`). |
| **MediaPipe transformation matrix orientation ambiguity** | Column-major 4x4 matrix extraction verified against synthetic rotation matrices in Vitest (`src/lib/cv/__tests__/pose.test.ts`). |
| **Demo data contamination** | Demo company (`VIGIL Demo Fleet`) is flagged `is_demo = true`, created only via explicit `npm run seed:demo`, and strictly blocked when `NODE_ENV === 'production'` unless `ALLOW_DEMO_SEED=true` is explicitly provided. |

---

## 3. System Topology

```
┌─────────────────────────────────────────────────────────────────────────┐
│                        Browser (Next.js App Router)                     │
│  ┌───────────────────────────────┐   ┌───────────────────────────────┐  │
│  │ /drive (Driver Workspace)     │   │ /admin (Fleet Command Center) │  │
│  │ - MediaPipe Face Landmarker   │   │ - Leaflet Dark Fleet Map      │  │
│  │ - EAR / MAR / PERCLOS / Pose  │   │ - Recharts Analytics          │  │
│  │ - Alertness + Hysteresis      │   │ - Supabase Realtime Feed      │  │
│  │ - Escalation L0-L3 + WebAudio │   │ - Driver CRUD & Lockout Admin │  │
│  │ - 2D Canvas WASD Simulator    │   │ - CSV / Printable PDF Reports │  │
│  │ - Offline Telemetry Queue     │   │ - Rest & Work Hour Monitor    │  │
│  └──────────────┬────────────────┘   └──────────────┬────────────────┘  │
└─────────────────┼───────────────────────────────────┼───────────────────┘
                  │ HTTPS + Same-Origin CSRF + SSR Cookies
                  ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                  Next.js Route Handlers (Server-Side)                   │
│  - /api/auth/*      (Register, Driver ID->Auth login, Password change)  │
│  - /api/admin/*     (Drivers, Reset PW, Lockout Override, Settings, CSV)│
│  - /api/trips/*     (Start, End, Active Trip recovery, Telemetry batch) │
│  - /api/cron/*      (90-day Telemetry retention cleanup)                │
└─────────────────┬───────────────────────────────────┬───────────────────┘
                  │                                   │
                  ▼ (Anon/SSR Cookie + RLS)           ▼ (Service Role Key - Server Only)
┌─────────────────────────────────────────────────────────────────────────┐
│                     Supabase (PostgreSQL + Auth + Realtime)             │
│  Tables: companies, company_settings, company_driver_counters,          │
│          profiles, trips, telemetry, events, monthly_scores,            │
│          lockout_history, driver_shifts, audit_log, login_attempts      │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 4. Mathematical & Algorithmic Specifications

### 4.1 Computer Vision Metrics (Local Only)
- **EAR (Eye Aspect Ratio)**
  - Left eye landmarks: `[362, 385, 387, 263, 373, 380]` (`p1..p6`)
  - Right eye landmarks: `[33, 160, 158, 133, 153, 144]` (`p1..p6`)
  - $\text{EAR} = \frac{\|p_2 - p_6\| + \|p_3 - p_5\|}{2 \cdot \|p_1 - p_4\|}$
  - $\text{EAR}_{\text{avg}} = \frac{\text{EAR}_{\text{left}} + \text{EAR}_{\text{right}}}{2}$
- **MAR (Mouth Aspect Ratio)**
  - Vertical pairs: `(81, 178)`, `(13, 14)`, `(311, 402)`; horizontal corners: `(78, 308)`
  - $\text{MAR} = \frac{d(81,178) + d(13,14) + d(311,402)}{3 \cdot d(78,308)}$
- **Calibration (10s)**
  - Requires `>= 30` valid centered frames with face detected (`baselineEAR >= 0.16`).
  - `EAR_CLOSED_THRESHOLD = max(0.15, 0.75 * baselineEAR)`
  - `baselinePitch = median(pitchSamples)`, `baselineYaw = median(yawSamples)`
- **PERCLOS**
  - Timestamp-weighted fraction of time `EAR_avg < EAR_CLOSED_THRESHOLD` over a 60-second sliding window.
- **Events**
  - Blink: `0.1s–0.4s`
  - Microsleep: `>= 0.5s`
  - Long closure: `>= 1.0s`
  - Sleeping override: `>= 2.0s`
  - Yawn: `MAR > 0.6` continuously for `>= 1.5s`
  - Head nod: `pitchDelta > 15°` for `>= 1.0s` followed by recovery (`pitchDelta <= 8°`)
  - Looking away: `|yawDelta| > 30°`, with pitch direction distinguishing looking up vs looking down
  - No face: `>= 3.0s` distracted warning, `>= 6.0s` drowsiness escalation

### 4.2 Alertness & State Machine
- `n_perclos = clamp01(PERCLOS / 0.30)`
- `n_closure = clamp01((avgClosure30 - 0.10) / 0.50)`
- `n_yawn = clamp01(yawnCountLast5min / 3)`
- `n_nod = clamp01(nodCountLast2min / 4)`
- `n_distract = clamp01(fractionLast30sLookingAwayOrNoFace / 0.40)`
- `risk = 0.40*n_perclos + 0.20*n_closure + 0.15*n_yawn + 0.15*n_nod + 0.10*n_distract`
- `alertnessRaw = 100 * (1 - risk)`
- `alertness = clamp(0.2 * alertnessRaw + 0.8 * previousAlertness, 0, 100)`
- **State thresholds**: `ALERT >= 80`, `DISTRACTED 60–79`, `DROWSY 30–59`, `SLEEPING < 30`.
- **Hysteresis**: 1000ms persistence before transitioning; +5 point margin required to recover upward (`ALERT >= 85`, `DISTRACTED >= 65`, `DROWSY >= 35`). Hard overrides (`closure >= 2.0s` or `noFace >= 6.0s`) bypass hysteresis delay for immediate safety response.

### 4.3 Trip Points & Rounding Precision
- Telemetry samples are recorded every 5 seconds; state durations (`alert_seconds`, `distracted_seconds`, `drowsy_seconds`, `speeding_seconds`) are accumulated in exact seconds during the trip.
- At trip end, minutes are computed as `seconds / 60` and rounded to 2 decimal places (`Math.round((seconds / 60) * 100) / 100`) before applying the points formula, and final trip points are rounded to the nearest integer (`Math.round(...)`):
  - `points = 1*alertMin + 1*distractedMin - 3*drowsyMin - 25*sleepEvents - 2*speedingMin - 3*harshBrakes + cleanTripBonus`
  - `cleanTripBonus = 20` if `durationMinutes >= 30 && drowsyMinutes === 0 && sleepEvents === 0`.
  - Harsh brake: driver-initiated deceleration `> 8 km/h/s` (automatic sleeping deceleration is excluded).

### 4.4 Monthly SafetyScore
- Computed across completed trips in the target `YYYY-MM` month:
  - `SafetyScore = 0.40*AvgAlertness + 0.20*SleepScore + 0.10*SpeedScore + 0.10*RestScore + 0.10*WorkloadScore + 0.10*ConsistencyScore`
  - Eligible when `total_driving_hours >= 20`. If `< 20` hours, score is marked `insufficient_data` (never fabricated for ranking/bonus).
  - Tiers: `>=90` Gold, `80–89` Silver, `70–79` Standard, `50–69` Coaching Needed, `<50` Safety Review.
  - Any bonus figure displayed in reports is explicitly labelled **SUGGESTION** (employer makes all final compensation decisions).

---

## 5. Directory Structure
```
vigil/
├── supabase/migrations/      # Complete SQL schema, RLS, atomic RPCs, retention
├── scripts/                  # Demo seed script (non-production)
├── src/
│   ├── app/                  # App Router pages & API route handlers
│   ├── components/           # Design system, Drive workspace, Admin command center
│   ├── lib/
│   │   ├── auth/             # Session, RBAC, rate limit, CSRF origin guard
│   │   ├── cv/               # MediaPipe, EAR/MAR/PERCLOS/Pose, Calibration, Alertness, Escalation
│   │   ├── scoring/          # Trip points & Monthly SafetyScore
│   │   ├── simulator/        # 2D Canvas vehicle physics & virtual GPS
│   │   ├── supabase/         # Browser, SSR Server, and Admin Service-Role clients
│   │   └── validation/       # Zod schemas
│   └── types/                # TypeScript domain & DB types
├── tests/                    # Vitest unit/integration & Playwright E2E tests
└── docs: ARCHITECTURE.md, SECURITY.md, README.md, CHANGELOG.md, DEVELOPMENT_STATUS.md
```
