# LinkedIn Post Draft — VIGIL

🚗🛡️ **Introducing VIGIL — Intelligent Driver Safety Monitoring & Fleet Management Platform**
*“See the risk. Prevent the danger. Protect every journey.”*

Built by **Beon Binesh**, **VIGIL** is a privacy-first, real-time driver alertness and fleet safety platform engineered from the ground up with **Next.js 14, TypeScript, MediaPipe Face Landmarker, Leaflet, Recharts, and Supabase (PostgreSQL + RLS + Realtime)**.

### 🔍 What Makes VIGIL Different?
- **100% On-Device Computer Vision (Zero Video Upload)**: Eye Aspect Ratio (EAR), Mouth Aspect Ratio (MAR), timestamp-weighted PERCLOS, and 3D head pose run strictly inside the driver’s browser via `@mediapipe/tasks-vision` WASM — raw camera frames, face images, and landmark meshes never leave the device.
- **Sunglasses / Cooling Glass Adaptive Analysis**: When tinted eyewear or glare occludes the eye region, VIGIL automatically detects the optical drop and switches to a **Multi-Signal Drowsiness Pipeline** weighting unobstructed **3D Head Nodding**, **Yawn Frequency (MAR)**, and **Gaze Distraction**, preventing false positives while still catching real fatigue.
- **Multi-Stage Escalation & Persistent Lockouts**: Progresses cleanly from `L1 Stay Alert` → `L2 Pull Over Safely` (880 Hz Web Audio alarm + visual flash) → `L3 Sleeping` (auto-decelerates the 2D WASD simulator, activates hazard lights, and enforces a server-verified rest lockout).
- **2D WASD Canvas Simulator & Authorized GPS Mode**: Supports safe simulated driver training alongside real-world GPS trip logging with an offline `localStorage` telemetry queue.
- **Fleet Command Center**: Live dark OpenStreetMap fleet tracking, Supabase Realtime alert feeds, rest/work-hour compliance flags, monthly SafetyScores & tiers, historical route replay, and CSV/printable PDF reports.
- **Security by Design**: Atomic database Driver ID generation (`VGL-0001`), one-time 12-character temporary passwords, mandatory first-login rotation, persistent rate limiting, strict Row Level Security (RLS), and immutable audit logs.

📸 *Screenshots attached below: Landing Page, Fleet Command Center (`/admin`), Driver Analytics & Route Replay (`/admin/drivers/[id]`), Driver Console (`/drive`), and Recovery Portal (`/forgot-password`).*

🔗 **Try it Live:** https://vigil-woad-mu.vercel.app  
💻 **Source Code (GitHub):** https://github.com/beoman001/vigil

#NextJS #TypeScript #ComputerVision #MediaPipe #Supabase #FleetManagement #DriverSafety #WebDevelopment #OpenSource #AI
