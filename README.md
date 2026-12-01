# VIGIL — Intelligent Driver Safety Monitoring & Fleet Management Platform

> **"See the risk. Prevent the danger. Protect every journey."**

VIGIL is a production-quality Next.js 14 + Supabase platform that evaluates driver alertness locally in the browser using `@mediapipe/tasks-vision`, supports a 2D WASD vehicle simulator and authorized GPS trip tracking, and provides fleet administrators with real-time maps, analytics, safety scoring, and lockout management.

> **Important Safety & Privacy Notice**
> - VIGIL provides **advisory** driver safety warnings only. It is **not** a medical diagnostic system or a substitute for regulated driver rest policies.
> - VIGIL **never** connects to or controls physical vehicle electronics. Simulator Mode is strictly a 2D HTML5 Canvas training simulation.
> - All camera inference runs 100% on-device. Raw video frames, images, facial landmarks, and transformation matrices are **never** uploaded or stored.

---

## Tech Stack
- **Frontend**: Next.js 14 (App Router), React 18, TypeScript, Tailwind CSS, Lucide React
- **Computer Vision**: `@mediapipe/tasks-vision` (Face Landmarker with local WASM), HTML5 Canvas, Web Audio API
- **Maps & Charts**: Leaflet, React Leaflet (`4.x`), OpenStreetMap / CARTO DarkMatter, Recharts
- **Backend & Security**: Next.js Route Handlers, Supabase Auth, Supabase PostgreSQL + Row Level Security, Supabase Realtime, Zod
- **Testing**: Vitest, React Testing Library, Playwright

---

## Setup & Installation

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env.local` and fill in your Supabase project credentials:
```bash
cp .env.example .env.local
```

Required variables:
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (server-side only; never expose to browser)
- `NEXT_PUBLIC_APP_URL` (e.g. `http://localhost:3000`)
- `CRON_SECRET` (random hex secret for `/api/cron/retention`)

### 3. Run Database Migration
Apply [`supabase/migrations/20261130000001_initial_schema.sql`](supabase/migrations/20261130000001_initial_schema.sql) in the Supabase SQL Editor or via Supabase CLI:
```bash
supabase db push
```

### 4. Optional Demo Seed (Non-Production Only)
Creates `VIGIL Demo Fleet` (`admin@demo.com` / `Demo@12345`), 10 demo drivers, and 30 days of simulated trips/telemetry/scores clearly flagged as `DEMO DATA`:
```bash
npm run seed:demo
```

---

## Development, Verification & Deployment Commands

### Development Server
```bash
npm run dev
```
Open `http://localhost:3000`.

### Typecheck, Lint & Automated Tests
```bash
npm run typecheck
npm run lint
npm test
npm run test:e2e
```

### Production Build & Start
```bash
npm run build
npm run start
```

### Vercel Deployment
1. Push repository to GitHub/GitLab and import into Vercel.
2. Set all environment variables from `.env.example` in Vercel Project Settings.
3. Configure a Vercel Cron Job calling `POST /api/cron/retention` daily with header `Authorization: Bearer <CRON_SECRET>` to enforce the 90-day telemetry retention policy.

### Firebase App Hosting Deployment (Next.js SSR + API Routes)
`apphosting.yaml` is included in the repository root for **Firebase App Hosting**:
1. Push this repository to GitHub.
2. In the [Firebase Console](https://console.firebase.google.com/) → **Build → App Hosting**, click **Get started** and connect your GitHub repository (`main` branch).
3. Store your secrets (`NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`, `RATE_LIMIT_PEPPER`) in Firebase Secret Manager via Firebase Console or CLI:
   ```bash
   npx firebase-tools login
   npx firebase-tools apphosting:secrets:set SUPABASE_SERVICE_ROLE_KEY
   npx firebase-tools apphosting:secrets:set NEXT_PUBLIC_SUPABASE_ANON_KEY
   npx firebase-tools apphosting:secrets:set CRON_SECRET
   npx firebase-tools apphosting:secrets:set RATE_LIMIT_PEPPER
   ```
4. Firebase App Hosting automatically builds and deploys the Next.js 14 App Router SSR pages and API Route Handlers.

---

## Credits
- **Created & Directed by**: **Beon Binesh**
- **Platform**: VIGIL — Intelligent Driver Safety Monitoring & Fleet Management Platform

