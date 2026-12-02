'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  Compass,
  Eye,
  EyeOff,
  Gamepad2,
  Lock,
  LogOut,
  MapPin,
  Navigation,
  Play,
  RefreshCw,
  Settings,
  ShieldAlert,
  Square,
  Volume2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type {
  Company,
  CompanySettings,
  DriverAlertState,
  MonthlyScore,
  Profile,
  Trip,
  TripMode,
} from '@/types/domain';
import { VigilLogo } from '@/components/ui/VigilLogo';
import { GlassPanel } from '@/components/ui/GlassPanel';
import { TierBadge } from '@/components/ui/StateBadge';
import { AlertnessGauge } from './AlertnessGauge';
import { SimulatorCanvas } from './SimulatorCanvas';
import { useFaceLandmarker } from '@/lib/cv/use-face-landmarker';
import { EscalationEngine, type EscalationStatus } from '@/lib/cv/escalation';
import { WebAudioAlarmController } from '@/lib/cv/audio-alarm';
import {
  createInitialSimulatorState,
  DEFAULT_SIM_START_LAT,
  DEFAULT_SIM_START_LNG,
  stepSimulator,
  type SimulatorControls,
  type SimulatorState,
} from '@/lib/simulator/engine';
import { OfflineTelemetryQueue } from '@/lib/telemetry/offline-queue';

interface DriverWorkspaceProps {
  profile: Profile;
  company: Company;
  settings: CompanySettings;
  initialActiveTrip: Trip | null;
  initialRecentTrips: Trip[];
  initialMonthlyScore: MonthlyScore | null;
  initialLockoutUntil: string | null;
  serverNow: string;
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatCountdown(ms: number): string {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const INITIAL_ESCALATION: EscalationStatus = {
  level: 'L0_NORMAL',
  bannerText: null,
  bannerTone: 'none',
  screenFlash: false,
  hazardLights: false,
  disableDrivingInput: false,
  autoDecelerateKmhPerSec: 0,
  shouldPlaySoftBeep: false,
  shouldPlayLoudAlarm: false,
  shouldPlayContinuousAlarm: false,
  newSleepIncidentKey: null,
  newEscalationEvent: null,
};

export function DriverWorkspace({
  profile,
  company,
  settings,
  initialActiveTrip,
  initialRecentTrips,
  initialMonthlyScore,
  initialLockoutUntil,
  serverNow,
}: DriverWorkspaceProps) {
  const router = useRouter();
  const isDev = process.env.NODE_ENV !== 'production';

  // Top bar & settings state (initialized from serverNow to prevent SSR hydration mismatch)
  const [mounted, setMounted] = useState(false);
  const [nowTime, setNowTime] = useState<Date>(() => new Date(serverNow));
  const [isOnline, setIsOnline] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [simStartLat, setSimStartLat] = useState(DEFAULT_SIM_START_LAT);
  const [simStartLng, setSimStartLng] = useState(DEFAULT_SIM_START_LNG);

  // Camera UI toggles
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [showPreview, setShowPreview] = useState(true);
  const [showMesh, setShowMesh] = useState(true);
  const [debugSimulateDrowsiness, setDebugSimulateDrowsiness] = useState(false);

  // Lockout & Trip state
  const [lockoutUntil, setLockoutUntil] = useState<string | null>(initialLockoutUntil);
  const [activeTrip, setActiveTrip] = useState<Trip | null>(initialActiveTrip);
  const [recentTrips, setRecentTrips] = useState<Trip[]>(initialRecentTrips);
  const [monthlyScore, setMonthlyScore] = useState<MonthlyScore | null>(initialMonthlyScore);
  const [tripMode, setTripMode] = useState<TripMode>(initialActiveTrip?.mode ?? 'simulator');
  const [tripBusy, setTripBusy] = useState(false);
  const [tripError, setTripError] = useState<string | null>(null);
  const [queuedCount, setQueuedCount] = useState(0);

  // GPS tracking state
  const [gpsStatus, setGpsStatus] = useState<
    'idle' | 'watching' | 'denied' | 'unavailable'
  >('idle');
  const [gpsCoords, setGpsCoords] = useState<{
    lat: number;
    lng: number;
    speedKmh: number;
    accuracy: number;
  } | null>(null);
  const [gpsDistanceKm, setGpsDistanceKm] = useState(initialActiveTrip?.distance_km ?? 0);
  const [gpsMaxSpeed, setGpsMaxSpeed] = useState(initialActiveTrip?.max_speed_kmh ?? 0);
  const prevGpsRef = useRef<{ lat: number; lng: number; ts: number } | null>(null);
  const gpsWatchIdRef = useRef<number | null>(null);

  // Simulator state
  const [simState, setSimState] = useState<SimulatorState>(() =>
    createInitialSimulatorState(DEFAULT_SIM_START_LAT, DEFAULT_SIM_START_LNG)
  );
  const simStateRef = useRef(simState);
  simStateRef.current = simState;

  const controlsRef = useRef<SimulatorControls>({
    accelerate: false,
    brakeOrReverse: false,
    steerLeft: false,
    steerRight: false,
  });

  // Escalation & Audio
  const escalationRef = useRef(new EscalationEngine());
  const audioRef = useRef<WebAudioAlarmController | null>(null);
  const queueRef = useRef<OfflineTelemetryQueue | null>(null);
  const [escalation, setEscalation] = useState<EscalationStatus>(INITIAL_ESCALATION);

  // Trip counters accumulated during active trip
  const tripAccumRef = useRef({
    alertSeconds: initialActiveTrip?.alert_seconds ?? 0,
    distractedSeconds: initialActiveTrip?.distracted_seconds ?? 0,
    drowsySeconds: initialActiveTrip?.drowsy_seconds ?? 0,
    sleepingSeconds: initialActiveTrip?.sleeping_seconds ?? 0,
    speedingSeconds: initialActiveTrip?.speeding_seconds ?? 0,
    alertnessSum: 0,
    alertnessSamples: 0,
    speedSum: 0,
    speedSamples: 0,
  });

  const [sessionDurationSec, setSessionDurationSec] = useState(0);

  const activeLockoutRemainingMs = useMemo(() => {
    if (!lockoutUntil) return 0;
    return Math.max(0, new Date(lockoutUntil).getTime() - nowTime.getTime());
  }, [lockoutUntil, nowTime]);
  const isLockedOut = activeLockoutRemainingMs > 0;

  // Dispatch CV events (yawn, head_nod, looking_away, no_face) to server
  const handleCVEvents = useCallback(
    async (
      events: Array<{ type: 'yawn' | 'head_nod' | 'looking_away' | 'no_face'; message: string }>
    ) => {
      if (!activeTrip) return;
      for (const ev of events) {
        try {
          await fetch('/api/events', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              tripId: activeTrip.id,
              eventType: ev.type,
              severity: ev.type === 'no_face' ? 'warning' : 'info',
              message: ev.message,
            }),
          });
        } catch {
          // Non-critical event logging should not disrupt driving monitoring
        }
      }
    },
    [activeTrip]
  );

  const { videoRef, overlayRef, snapshot, startCalibration, restartCamera } =
    useFaceLandmarker({
      enabled: cameraEnabled,
      showMesh,
      defaultEarThreshold: settings.ear_threshold,
      debugForceDrowsy: isDev && debugSimulateDrowsiness,
      onCVEvents: handleCVEvents,
    });

  const latestCVRef = useRef(snapshot);
  latestCVRef.current = snapshot;

  // Initialize audio & offline queue once on mount
  useEffect(() => {
    setMounted(true);
    setNowTime(new Date());
    audioRef.current = new WebAudioAlarmController();
    queueRef.current = new OfflineTelemetryQueue();
    setQueuedCount(queueRef.current.size());

    setIsOnline(typeof navigator !== 'undefined' ? navigator.onLine : true);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      audioRef.current?.dispose();
    };
  }, []);

  // Clock + session duration + trip second-level accumulator (1 Hz)
  useEffect(() => {
    const timer = setInterval(() => {
      setNowTime(new Date());
      if (activeTrip) {
        const startedMs = new Date(activeTrip.started_at).getTime();
        setSessionDurationSec(Math.max(0, Math.floor((Date.now() - startedMs) / 1000)));

        const cv = latestCVRef.current;
        const speed =
          activeTrip.mode === 'simulator'
            ? Math.abs(simStateRef.current.speedKmh)
            : gpsCoords?.speedKmh ?? 0;

        const acc = tripAccumRef.current;
        if (cv.state === 'ALERT') acc.alertSeconds += 1;
        else if (cv.state === 'DISTRACTED') acc.distractedSeconds += 1;
        else if (cv.state === 'DROWSY') acc.drowsySeconds += 1;
        else if (cv.state === 'SLEEPING') acc.sleepingSeconds += 1;

        if (speed > settings.speed_limit_kmh) {
          acc.speedingSeconds += 1;
        }
        acc.alertnessSum += cv.alertness;
        acc.alertnessSamples += 1;
        acc.speedSum += speed;
        acc.speedSamples += 1;
      } else {
        setSessionDurationSec(0);
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [activeTrip, gpsCoords?.speedKmh, settings.speed_limit_kmh]);

  // Escalation Engine loop (runs every 250ms)
  useEffect(() => {
    const interval = setInterval(() => {
      const cv = latestCVRef.current;
      const esc = escalationRef.current.step(Date.now(), cv.state, cv.alertness);
      setEscalation(esc);

      const audio = audioRef.current;
      if (audio) {
        if (esc.shouldPlayContinuousAlarm) {
          audio.startContinuousAlarm();
        } else {
          audio.stopContinuousAlarm();
          if (esc.shouldPlayLoudAlarm) {
            audio.playLoudAlarm();
          } else if (esc.shouldPlaySoftBeep) {
            audio.playSoftBeep();
          }
        }
      }

      if (esc.newEscalationEvent && activeTrip) {
        void fetch('/api/events', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tripId: activeTrip.id,
            eventType: esc.newEscalationEvent.eventType,
            severity: esc.newEscalationEvent.level === 'L3_SLEEPING' ? 'critical' : 'warning',
            incidentKey: esc.newSleepIncidentKey,
            message: esc.newEscalationEvent.message,
          }),
        })
          .then(async (res) => {
            if (res.ok && esc.newSleepIncidentKey) {
              const data = await res.json();
              if (data.lockoutUntil) {
                setLockoutUntil(data.lockoutUntil);
              }
            }
          })
          .catch(() => {});
      } else if (esc.newSleepIncidentKey && !activeTrip) {
        // Record sleeping lockout even outside an active trip if driver triggers L3
        void fetch('/api/events', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tripId: null,
            eventType: 'sleep_l3',
            severity: 'critical',
            incidentKey: esc.newSleepIncidentKey,
            message: 'L3 Sleeping detected during monitoring — safety lockout applied',
          }),
        })
          .then(async (res) => {
            if (res.ok) {
              const data = await res.json();
              if (data.lockoutUntil) {
                setLockoutUntil(data.lockoutUntil);
              }
            }
          })
          .catch(() => {});
      }
    }, 250);

    return () => clearInterval(interval);
  }, [activeTrip]);

  // 2D Simulator animation loop (60 FPS requestAnimationFrame with delta-time clamping)
  useEffect(() => {
    if (tripMode !== 'simulator') return;

    let rafId = 0;
    let lastTs = performance.now();

    const loop = (now: number) => {
      const dtSec = (now - lastTs) / 1000;
      lastTs = now;

      const disableInput =
        escalation.disableDrivingInput || isLockedOut || !activeTrip;

      const { next } = stepSimulator(simStateRef.current, {
        dtSeconds: dtSec,
        controls: controlsRef.current,
        disableInput,
        autoDecelerateKmhPerSec: escalation.autoDecelerateKmhPerSec,
        forceHazards: escalation.hazardLights,
      });

      simStateRef.current = next;
      setSimState(next);
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [activeTrip, escalation.autoDecelerateKmhPerSec, escalation.disableDrivingInput, escalation.hazardLights, isLockedOut, tripMode]);

  // GPS Trip Mode watcher
  useEffect(() => {
    if (!activeTrip || activeTrip.mode !== 'gps') {
      if (gpsWatchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(gpsWatchIdRef.current);
        gpsWatchIdRef.current = null;
      }
      setGpsStatus('idle');
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus('unavailable');
      return;
    }

    setGpsStatus('watching');
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const ts = pos.timestamp || Date.now();
        let speedKmh =
          pos.coords.speed !== null && Number.isFinite(pos.coords.speed)
            ? Math.max(0, pos.coords.speed * 3.6)
            : 0;

        if (prevGpsRef.current) {
          const dist = haversineKm(prevGpsRef.current.lat, prevGpsRef.current.lng, lat, lng);
          const dtHours = Math.max(1e-5, (ts - prevGpsRef.current.ts) / 3600000);
          if (dist < 5) {
            setGpsDistanceKm((d) => d + dist);
            if (pos.coords.speed === null) {
              speedKmh = dist / dtHours;
            }
          }
        }
        prevGpsRef.current = { lat, lng, ts };
        setGpsMaxSpeed((m) => Math.max(m, speedKmh));
        setGpsCoords({
          lat,
          lng,
          speedKmh,
          accuracy: pos.coords.accuracy,
        });
        setGpsStatus('watching');
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setGpsStatus('denied');
        } else {
          setGpsStatus('unavailable');
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 3000,
        timeout: 10000,
      }
    );

    gpsWatchIdRef.current = watchId;
    return () => {
      navigator.geolocation.clearWatch(watchId);
      gpsWatchIdRef.current = null;
    };
  }, [activeTrip]);

  // Telemetry batching & offline queue flush every 5 seconds
  const flushTelemetryQueue = useCallback(async () => {
    const queue = queueRef.current;
    if (!queue) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setQueuedCount(queue.size());
      return;
    }

    const res = await queue.flush(async (items) => {
      const response = await fetch('/api/telemetry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
      });
      return response.ok;
    });
    setQueuedCount(res.remainingCount);
  }, []);

  useEffect(() => {
    if (!activeTrip) return;

    const timer = setInterval(() => {
      const queue = queueRef.current;
      if (!queue) return;

      const cv = latestCVRef.current;
      const isSim = activeTrip.mode === 'simulator';
      const lat = isSim ? simStateRef.current.latitude : gpsCoords?.lat ?? null;
      const lng = isSim ? simStateRef.current.longitude : gpsCoords?.lng ?? null;
      const speed = isSim
        ? Math.abs(simStateRef.current.speedKmh)
        : gpsCoords?.speedKmh ?? 0;

      queue.enqueue({
        trip_id: activeTrip.id,
        idempotency_key: `${activeTrip.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        recorded_at: new Date().toISOString(),
        state: cv.state as DriverAlertState,
        alertness: Math.round(cv.alertness * 100) / 100,
        speed_kmh: Math.round(speed * 100) / 100,
        latitude: lat,
        longitude: lng,
        is_simulated: isSim,
        ear: Math.round(cv.metrics.ear * 10000) / 10000,
        perclos: Math.round(cv.metrics.perclos * 10000) / 10000,
      });

      setQueuedCount(queue.size());
      void flushTelemetryQueue();
    }, 5000);

    return () => clearInterval(timer);
  }, [activeTrip, flushTelemetryQueue, gpsCoords]);

  useEffect(() => {
    if (isOnline) {
      void flushTelemetryQueue();
    }
  }, [isOnline, flushTelemetryQueue]);

  const handleControlsChange = useCallback((c: SimulatorControls) => {
    controlsRef.current = c;
  }, []);

  async function handleStartTrip() {
    audioRef.current?.unlock();
    setTripError(null);

    if (isLockedOut) {
      setTripError('Cannot start trip while safety lockout is active.');
      return;
    }

    setTripBusy(true);
    try {
      let startLat: number | null = tripMode === 'simulator' ? simStartLat : gpsCoords?.lat ?? null;
      let startLng: number | null = tripMode === 'simulator' ? simStartLng : gpsCoords?.lng ?? null;

      if (tripMode === 'gps' && startLat === null && navigator.geolocation) {
        await new Promise<void>((resolve) => {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              startLat = pos.coords.latitude;
              startLng = pos.coords.longitude;
              setGpsCoords({
                lat: startLat,
                lng: startLng,
                speedKmh: 0,
                accuracy: pos.coords.accuracy,
              });
              resolve();
            },
            () => resolve(),
            { timeout: 4000 }
          );
        });
      }

      const res = await fetch('/api/trips/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: tripMode,
          startLat,
          startLng,
          isSimulatedCoords: tripMode === 'simulator',
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409 && data.trip) {
          setActiveTrip(data.trip);
        } else {
          setTripError(data.error || 'Unable to start trip');
        }
        setTripBusy(false);
        return;
      }

      tripAccumRef.current = {
        alertSeconds: 0,
        distractedSeconds: 0,
        drowsySeconds: 0,
        sleepingSeconds: 0,
        speedingSeconds: 0,
        alertnessSum: 0,
        alertnessSamples: 0,
        speedSum: 0,
        speedSamples: 0,
      };
      setSimState(createInitialSimulatorState(simStartLat, simStartLng));
      setGpsDistanceKm(0);
      setGpsMaxSpeed(0);
      prevGpsRef.current = null;
      setActiveTrip(data.trip);
    } catch {
      setTripError('Network error starting trip.');
    } finally {
      setTripBusy(false);
    }
  }

  async function handleEndTrip() {
    if (!activeTrip) return;
    setTripBusy(true);
    setTripError(null);

    try {
      await flushTelemetryQueue();

      const acc = tripAccumRef.current;
      const isSim = activeTrip.mode === 'simulator';
      const distanceKm = isSim ? simStateRef.current.distanceKm : gpsDistanceKm;
      const maxSpeedKmh = isSim ? simStateRef.current.maxSpeedKmh : gpsMaxSpeed;
      const avgSpeedKmh =
        acc.speedSamples > 0 ? acc.speedSum / acc.speedSamples : 0;
      const avgAlertness =
        acc.alertnessSamples > 0
          ? acc.alertnessSum / acc.alertnessSamples
          : latestCVRef.current.alertness;

      const res = await fetch('/api/trips/end', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tripId: activeTrip.id,
          status: 'completed',
          distanceKm,
          maxSpeedKmh,
          avgSpeedKmh,
          avgAlertness,
          alertSeconds: acc.alertSeconds,
          distractedSeconds: acc.distractedSeconds,
          drowsySeconds: acc.drowsySeconds,
          sleepingSeconds: acc.sleepingSeconds,
          speedingSeconds: acc.speedingSeconds,
          harshBrakesCount: isSim ? simStateRef.current.harshBrakesCount : 0,
          endLat: isSim ? simStateRef.current.latitude : gpsCoords?.lat ?? null,
          endLng: isSim ? simStateRef.current.longitude : gpsCoords?.lng ?? null,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setTripError(data.error || 'Failed to end trip');
        setTripBusy(false);
        return;
      }

      setActiveTrip(null);
      if (data.trip) {
        setRecentTrips((prev) => [data.trip, ...prev].slice(0, 10));
      }
      if (data.monthlyScore) {
        setMonthlyScore(data.monthlyScore);
      }
    } catch {
      setTripError('Network error ending trip.');
    } finally {
      setTripBusy(false);
    }
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  const currentSpeed =
    tripMode === 'simulator'
      ? Math.abs(simState.speedKmh)
      : gpsCoords?.speedKmh ?? 0;
  const currentDistance =
    tripMode === 'simulator' ? simState.distanceKm : gpsDistanceKm;
  const currentMaxSpeed =
    tripMode === 'simulator' ? simState.maxSpeedKmh : gpsMaxSpeed;
  const avgSpeedDisplay =
    tripAccumRef.current.speedSamples > 0
      ? tripAccumRef.current.speedSum / tripAccumRef.current.speedSamples
      : 0;

  return (
    <div className="relative min-h-screen bg-vigil-bg text-slate-100">
      {/* L2/L3 Screen Flash Overlay */}
      {escalation.screenFlash && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-40 bg-vigil-sleeping animate-vigil-flash"
        />
      )}

      {/* TOP BAR */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-vigil-bg/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-4">
            <VigilLogo href="/" size="sm" subtitle={company.name} />
            <span className="rounded-md border border-vigil-cyan/30 bg-vigil-cyan/10 px-2.5 py-1 font-mono text-xs font-semibold text-vigil-cyan">
              {profile.driver_id}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono ${
                isOnline
                  ? 'border-vigil-alert/30 bg-vigil-alert/10 text-vigil-alert'
                  : 'border-vigil-distracted/30 bg-vigil-distracted/10 text-vigil-distracted'
              }`}
            >
              {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              {isOnline ? 'ONLINE' : 'OFFLINE'}
              {queuedCount > 0 && <span className="text-slate-300">({queuedCount} queued)</span>}
            </div>

            <div className="hidden font-mono text-slate-300 sm:block" suppressHydrationWarning>
              {mounted ? nowTime.toLocaleTimeString([], { hour12: false }) : '--:--:--'}
            </div>

            <button
              type="button"
              onClick={() => {
                audioRef.current?.unlock();
                setShowSettings((s) => !s);
              }}
              aria-label="Driver settings"
              className="rounded-lg border border-white/10 bg-white/[0.04] p-2 text-slate-300 transition hover:border-vigil-cyan/40 hover:text-white"
            >
              <Settings className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-slate-300 transition hover:border-rose-400/40 hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" />
              Logout
            </button>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6">
        {/* Settings Panel */}
        {showSettings && (
          <GlassPanel className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-white">Driver Console Settings</h2>
                <p className="text-xs text-slate-400">
                  Company speed limit: {settings.speed_limit_kmh} km/h &middot; Lockout duration:{' '}
                  {settings.lockout_duration_minutes}m
                </p>
              </div>
              <button
                type="button"
                onClick={() => audioRef.current?.playSoftBeep()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-vigil-cyan/30 bg-vigil-cyan/10 px-3 py-1.5 text-xs font-medium text-vigil-cyan"
              >
                <Volume2 className="h-3.5 w-3.5" />
                Test Audio Alert
              </button>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] uppercase tracking-wider text-slate-400">
                  Simulator Start Latitude
                </label>
                <input
                  type="number"
                  step="0.0001"
                  value={simStartLat}
                  onChange={(e) => setSimStartLat(Number(e.target.value) || DEFAULT_SIM_START_LAT)}
                  className="mt-1 w-full rounded-lg border border-white/10 bg-vigil-surface px-3 py-1.5 font-mono text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] uppercase tracking-wider text-slate-400">
                  Simulator Start Longitude
                </label>
                <input
                  type="number"
                  step="0.0001"
                  value={simStartLng}
                  onChange={(e) => setSimStartLng(Number(e.target.value) || DEFAULT_SIM_START_LNG)}
                  className="mt-1 w-full rounded-lg border border-white/10 bg-vigil-surface px-3 py-1.5 font-mono text-xs text-white"
                />
              </div>
            </div>
          </GlassPanel>
        )}

        {/* Persistent Server-Enforced Lockout Banner */}
        {isLockedOut && (
          <GlassPanel className="border-vigil-sleeping/50 bg-vigil-sleeping/15 p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <Lock className="mt-0.5 h-6 w-6 shrink-0 text-vigil-sleeping" />
                <div>
                  <h2 className="text-base font-semibold text-white">
                    Safety Lockout Active — Trip Start Disabled
                  </h2>
                  <p className="mt-1 text-xs text-rose-200">
                    An L3 sleeping incident triggered a mandatory rest lockout. Only an authorized
                    Fleet Administrator can override this lockout before expiration.
                  </p>
                </div>
              </div>
              <div className="rounded-lg border border-vigil-sleeping/40 bg-vigil-bg/80 px-4 py-2 text-center">
                <div className="text-[10px] uppercase tracking-widest text-rose-300">
                  Time Remaining
                </div>
                <div className="font-mono text-2xl font-semibold text-vigil-sleeping">
                  {formatCountdown(activeLockoutRemainingMs)}
                </div>
              </div>
            </div>
          </GlassPanel>
        )}

        {/* Cooling Glass / Multi-Signal Monitoring Advisory */}
        {snapshot.eyewear.advisory && (
          <div
            role="status"
            className="flex items-center gap-3 rounded-xl border border-vigil-cyan/40 bg-vigil-cyan/10 px-4 py-2.5 text-xs font-medium text-cyan-100"
          >
            <Eye className="h-4 w-4 shrink-0 text-vigil-cyan" />
            <span>{snapshot.eyewear.advisory}</span>
          </div>
        )}

        {/* Active Escalation Alert Banner */}
        {escalation.bannerText && (
          <div
            role="alert"
            className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-sm font-semibold ${
              escalation.bannerTone === 'red'
                ? 'border-vigil-sleeping/60 bg-vigil-sleeping/20 text-rose-100'
                : 'border-vigil-distracted/50 bg-vigil-distracted/15 text-amber-100'
            }`}
          >
            <ShieldAlert className="h-5 w-5 shrink-0" />
            <span>{escalation.bannerText}</span>
          </div>
        )}

        {/* MAIN 3-COLUMN GRID */}
        <div className="grid gap-5 lg:grid-cols-12">
          {/* LEFT: WEBCAM + FACE LANDMARKER */}
          <GlassPanel className="flex flex-col justify-between p-5 lg:col-span-5">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white">On-Device Vision Sensor</h2>
                  <p className="text-[11px] text-slate-400">
                    Zero video upload &middot; Local MediaPipe Face Landmarker
                  </p>
                </div>
                <div className="flex items-center gap-2 font-mono text-xs">
                  <span className="rounded border border-white/10 bg-vigil-surface px-2 py-0.5 text-vigil-cyan">
                    {snapshot.fps} FPS
                  </span>
                  <span
                    className={`rounded border px-2 py-0.5 ${
                      snapshot.cameraStatus === 'active'
                        ? 'border-vigil-alert/30 bg-vigil-alert/10 text-vigil-alert'
                        : 'border-vigil-sleeping/30 bg-vigil-sleeping/10 text-vigil-sleeping'
                    }`}
                  >
                    {snapshot.cameraStatus.toUpperCase()}
                  </span>
                </div>
              </div>

              <div className="relative mt-4 aspect-video overflow-hidden rounded-xl border border-white/10 bg-vigil-surface">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className={`h-full w-full -scale-x-100 object-cover ${
                    showPreview && snapshot.cameraStatus === 'active' ? 'opacity-100' : 'opacity-0'
                  }`}
                />
                <canvas
                  ref={overlayRef}
                  className={`pointer-events-none absolute inset-0 h-full w-full -scale-x-100 object-cover ${
                    showPreview && showMesh ? 'opacity-100' : 'opacity-0'
                  }`}
                />

                {!showPreview && snapshot.cameraStatus === 'active' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-vigil-bg/90 text-xs text-slate-400">
                    <EyeOff className="mb-2 h-6 w-6 text-slate-500" />
                    Preview hidden (local inference active)
                  </div>
                )}

                {snapshot.cameraStatus !== 'active' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center">
                    <CameraOff className="mb-2 h-7 w-7 text-vigil-drowsy" />
                    <p className="text-xs font-medium text-slate-200">
                      {snapshot.cameraError || 'Initializing camera feed...'}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setCameraEnabled(true);
                        void restartCamera();
                      }}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-vigil-cyan/40 bg-vigil-cyan/15 px-3 py-1.5 text-xs font-medium text-vigil-cyan"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Retry Camera
                    </button>
                  </div>
                )}
              </div>

              {snapshot.modelError && (
                <div className="mt-3 rounded-lg border border-vigil-drowsy/30 bg-vigil-drowsy/10 p-2.5 text-xs text-orange-200">
                  Vision model notice: {snapshot.modelError}
                </div>
              )}

              {/* Camera Controls */}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowPreview((p) => !p)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-slate-200 hover:border-vigil-cyan/40"
                >
                  {showPreview ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  {showPreview ? 'Hide Preview' : 'Show Preview'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowMesh((m) => !m)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs ${
                    showMesh
                      ? 'border-vigil-cyan/40 bg-vigil-cyan/10 text-vigil-cyan'
                      : 'border-white/10 bg-white/[0.04] text-slate-300'
                  }`}
                >
                  <Camera className="h-3.5 w-3.5" />
                  Mesh {showMesh ? 'On' : 'Off'}
                </button>
                <button
                  type="button"
                  onClick={startCalibration}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-slate-200 hover:border-vigil-cyan/40"
                >
                  <Compass className="h-3.5 w-3.5 text-vigil-cyan" />
                  {snapshot.calibration.phase === 'calibrating'
                    ? `Calibrating (${snapshot.calibration.secondsRemaining}s)`
                    : 'Calibrate 10s'}
                </button>
              </div>
            </div>

            {/* Calibration Status Bar */}
            <div className="mt-4 rounded-lg border border-white/10 bg-vigil-surface/80 p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Calibration Status</span>
                <span className="font-mono text-slate-200">
                  {snapshot.calibration.phase.toUpperCase()}
                </span>
              </div>
              {snapshot.calibration.phase === 'calibrating' && (
                <div className="mt-2">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full bg-vigil-cyan transition-all"
                      style={{ width: `${snapshot.calibration.progressPct}%` }}
                    />
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-400">
                    Keep face centered, eyes open, looking forward ({snapshot.calibration.sampleCount} frames).
                  </p>
                </div>
              )}
              {snapshot.calibration.phase === 'calibrated' && snapshot.calibration.baseline && (
                <p className="mt-1 font-mono text-[11px] text-vigil-alert">
                  Baseline EAR {snapshot.calibration.baseline.baselineEAR.toFixed(3)} &middot; Closed &lt;{' '}
                  {snapshot.calibration.baseline.earClosedThreshold.toFixed(3)}
                </p>
              )}
              {snapshot.calibration.phase === 'failed' && snapshot.calibration.failureReason && (
                <p className="mt-1 text-[11px] text-vigil-drowsy">
                  {snapshot.calibration.failureReason}
                </p>
              )}
            </div>
          </GlassPanel>

          {/* CENTER: ALERTNESS GAUGE & METRICS */}
          <GlassPanel glow className="flex flex-col justify-between p-5 lg:col-span-3">
            <div>
              <h2 className="text-sm font-semibold text-white">Driver Alertness</h2>
              <p className="text-[11px] text-slate-400">
                EMA-smoothed telemetry &amp; gaze state
              </p>
              <div className="mt-4">
                <AlertnessGauge
                  score={snapshot.alertness}
                  state={snapshot.state}
                  ear={snapshot.metrics.ear}
                  mar={snapshot.metrics.mar}
                  perclos={snapshot.metrics.perclos}
                  pitchDelta={snapshot.metrics.pitchDelta}
                  yawDelta={snapshot.metrics.yawDelta}
                  sessionDurationSeconds={sessionDurationSec}
                />
              </div>
            </div>

            <div className="mt-4 space-y-2 border-t border-white/10 pt-3 text-xs">
              <div className="flex items-center justify-between text-slate-400">
                <span>Gaze Direction</span>
                <span className="font-mono uppercase text-slate-200">
                  {snapshot.metrics.gazeDirection.replace('_', ' ')}
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-400">
                <span>Yawns (5m) / Nods (2m)</span>
                <span className="font-mono text-slate-200">
                  {snapshot.metrics.yawnCountLast5min} / {snapshot.metrics.nodCountLast2min}
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-400">
                <span>Eyewear / Signal</span>
                <span
                  className={`font-mono text-[11px] ${
                    snapshot.eyewear.status === 'sunglasses_detected'
                      ? 'text-vigil-distracted'
                      : 'text-vigil-alert'
                  }`}
                >
                  {snapshot.eyewear.status === 'sunglasses_detected'
                    ? `COOLING GLASS (${snapshot.eyewear.signalConfidencePct}%)`
                    : snapshot.eyewear.status === 'clear_glasses'
                      ? `CLEAR GLASSES (${snapshot.eyewear.signalConfidencePct}%)`
                      : `FULL OCULAR (${snapshot.eyewear.signalConfidencePct}%)`}
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-400">
                <span>Active Channels</span>
                <span className="font-mono text-[11px] text-slate-300">
                  {snapshot.eyewear.activeSignals.eyes ? 'EYE+' : ''}MAR+POSE+GAZE
                </span>
              </div>

              {isDev && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      audioRef.current?.unlock();
                      setDebugSimulateDrowsiness((d) => !d);
                    }}
                    className={`w-full rounded-lg border px-3 py-2 font-mono text-xs font-medium transition ${
                      debugSimulateDrowsiness
                        ? 'border-vigil-drowsy bg-vigil-drowsy/20 text-orange-200'
                        : 'border-dashed border-amber-400/40 bg-amber-400/10 text-amber-200 hover:bg-amber-400/15'
                    }`}
                  >
                    {debugSimulateDrowsiness
                      ? 'DEV ONLY: Stop Simulated Drowsiness'
                      : 'DEV ONLY: Simulate Drowsiness'}
                  </button>
                </div>
              )}
            </div>
          </GlassPanel>

          {/* RIGHT: SIMULATOR / GPS & TRIP CONTROLS */}
          <GlassPanel className="flex flex-col justify-between p-5 lg:col-span-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-white">Trip &amp; Operating Mode</h2>
                <div className="inline-flex rounded-lg border border-white/10 bg-vigil-surface p-0.5 text-xs">
                  <button
                    type="button"
                    disabled={Boolean(activeTrip)}
                    onClick={() => setTripMode('simulator')}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition disabled:opacity-50 ${
                      tripMode === 'simulator'
                        ? 'bg-vigil-cyan text-slate-950 font-medium'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Gamepad2 className="h-3.5 w-3.5" />
                    Simulator
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(activeTrip)}
                    onClick={() => setTripMode('gps')}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition disabled:opacity-50 ${
                      tripMode === 'gps'
                        ? 'bg-vigil-cyan text-slate-950 font-medium'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Navigation className="h-3.5 w-3.5" />
                    GPS Mode
                  </button>
                </div>
              </div>

              <div className="mt-4">
                {tripMode === 'simulator' ? (
                  <SimulatorCanvas
                    simState={simState}
                    speedLimitKmh={settings.speed_limit_kmh}
                    disableInput={escalation.disableDrivingInput || isLockedOut || !activeTrip}
                    onControlsChange={handleControlsChange}
                  />
                ) : (
                  <div className="rounded-xl border border-white/10 bg-vigil-surface/80 p-5">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-vigil-cyan">
                        <MapPin className="h-4 w-4" />
                        Authorized Real GPS Telemetry
                      </span>
                      <span className="rounded border border-white/10 px-2 py-0.5 font-mono text-[11px] uppercase text-slate-300">
                        {gpsStatus}
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-slate-400">
                      Records device coordinates with explicit location consent. VIGIL never
                      connects to or controls vehicle electronics.
                    </p>
                    <div className="mt-4 grid grid-cols-2 gap-3 font-mono text-xs">
                      <div className="rounded-lg border border-white/10 bg-vigil-bg p-3">
                        <div className="text-[10px] text-slate-500">LATITUDE</div>
                        <div className="mt-1 text-white">
                          {gpsCoords ? gpsCoords.lat.toFixed(5) : '--'}
                        </div>
                      </div>
                      <div className="rounded-lg border border-white/10 bg-vigil-bg p-3">
                        <div className="text-[10px] text-slate-500">LONGITUDE</div>
                        <div className="mt-1 text-white">
                          {gpsCoords ? gpsCoords.lng.toFixed(5) : '--'}
                        </div>
                      </div>
                    </div>
                    {gpsStatus === 'denied' && (
                      <div className="mt-3 flex items-center gap-2 rounded-lg border border-vigil-drowsy/40 bg-vigil-drowsy/10 p-2.5 text-xs text-orange-200">
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        Location permission denied or revoked. Allow GPS access in your browser to
                        record real coordinates.
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Trip Metrics & Start/End Controls */}
            <div className="mt-4 space-y-3 border-t border-white/10 pt-4">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg border border-white/10 bg-vigil-surface/80 p-2">
                  <div className="text-[10px] uppercase text-slate-400">Distance</div>
                  <div className="mt-0.5 font-mono text-sm text-white">
                    {currentDistance.toFixed(2)} km
                  </div>
                </div>
                <div className="rounded-lg border border-white/10 bg-vigil-surface/80 p-2">
                  <div className="text-[10px] uppercase text-slate-400">Max Speed</div>
                  <div className="mt-0.5 font-mono text-sm text-white">
                    {Math.round(currentMaxSpeed)} km/h
                  </div>
                </div>
                <div className="rounded-lg border border-white/10 bg-vigil-surface/80 p-2">
                  <div className="text-[10px] uppercase text-slate-400">Avg Speed</div>
                  <div className="mt-0.5 font-mono text-sm text-white">
                    {Math.round(avgSpeedDisplay)} km/h
                  </div>
                </div>
              </div>

              {tripError && (
                <div className="rounded-lg border border-vigil-sleeping/40 bg-vigil-sleeping/10 px-3 py-2 text-xs text-rose-200">
                  {tripError}
                </div>
              )}

              <div className="flex items-center gap-3">
                {!activeTrip ? (
                  <button
                    type="button"
                    disabled={tripBusy || isLockedOut}
                    onClick={handleStartTrip}
                    className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-vigil-cyan py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Play className="h-4 w-4" />
                    Start Trip ({tripMode === 'simulator' ? 'Simulator' : 'GPS'})
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={tripBusy}
                    onClick={handleEndTrip}
                    className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-vigil-sleeping/50 bg-vigil-sleeping/20 py-2.5 text-sm font-semibold text-rose-100 transition hover:bg-vigil-sleeping/30 disabled:opacity-50"
                  >
                    <Square className="h-4 w-4" />
                    End Trip ({Math.round(currentSpeed)} km/h)
                  </button>
                )}
              </div>
            </div>
          </GlassPanel>
        </div>

        {/* PERSONAL SAFETY STATS & RECENT TRIPS */}
        <div className="grid gap-5 lg:grid-cols-12">
          <GlassPanel className="p-5 lg:col-span-4">
            <h3 className="text-sm font-semibold text-white">Personal Monthly Standing</h3>
            {monthlyScore ? (
              <div className="mt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-400">Safety Tier</span>
                  <TierBadge tier={monthlyScore.tier} />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-400">SafetyScore</span>
                  <span className="font-mono text-lg font-semibold text-vigil-cyan">
                    {monthlyScore.eligible && monthlyScore.safety_score !== null
                      ? monthlyScore.safety_score.toFixed(1)
                      : 'Need 20h'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-400">Monthly Points</span>
                  <span className="font-mono text-sm text-white">{monthlyScore.total_points}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-400">Driving Hours</span>
                  <span className="font-mono text-sm text-white">
                    {monthlyScore.driving_hours.toFixed(1)} h
                  </span>
                </div>
              </div>
            ) : (
              <p className="mt-3 text-xs text-slate-400">
                Complete your first trip to compute monthly safety metrics. Eligibility requires 20
                monthly driving hours.
              </p>
            )}
          </GlassPanel>

          <GlassPanel className="p-5 lg:col-span-8">
            <h3 className="text-sm font-semibold text-white">Recent Personal Trips</h3>
            {recentTrips.length === 0 ? (
              <p className="mt-3 text-xs text-slate-400">
                No completed trips recorded yet. Start a Simulator or GPS trip above.
              </p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-slate-400">
                      <th className="py-2 pr-3 font-medium">Started</th>
                      <th className="py-2 pr-3 font-medium">Mode</th>
                      <th className="py-2 pr-3 font-medium">Distance</th>
                      <th className="py-2 pr-3 font-medium">Avg Alert</th>
                      <th className="py-2 pr-3 font-medium">Sleep Events</th>
                      <th className="py-2 font-medium text-right">Points</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5 font-mono">
                    {recentTrips.map((trip) => (
                      <tr key={trip.id}>
                        <td className="py-2 pr-3 text-slate-300" suppressHydrationWarning>
                          {mounted
                            ? new Date(trip.started_at).toLocaleString()
                            : trip.started_at.slice(0, 16).replace('T', ' ')}
                        </td>
                        <td className="py-2 pr-3 uppercase text-vigil-cyan">{trip.mode}</td>
                        <td className="py-2 pr-3 text-slate-200">
                          {Number(trip.distance_km).toFixed(2)} km
                        </td>
                        <td className="py-2 pr-3 text-slate-200">
                          {Number(trip.avg_alertness).toFixed(1)}
                        </td>
                        <td className="py-2 pr-3 text-slate-200">{trip.sleep_events_count}</td>
                        <td className="py-2 text-right font-semibold text-vigil-alert">
                          {trip.points_earned}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </GlassPanel>
        </div>
      </main>
    </div>
  );
}
