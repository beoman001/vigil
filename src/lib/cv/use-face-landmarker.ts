'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FaceLandmarker,
  FilesetResolver,
  type NormalizedLandmark,
} from '@mediapipe/tasks-vision';
import {
  computeBothEAR,
  computeMAR,
  extractHeadPoseDegrees,
  LEFT_EYE_INDICES,
  MOUTH_CORNERS,
  MOUTH_VERTICAL_PAIRS,
  RIGHT_EYE_INDICES,
} from './landmarks';
import { CalibrationSession, type CalibrationStatus } from './calibration';
import { DriverMetricsTracker, type TrackedCVMetrics } from './metrics-tracker';
import { AlertnessEngine } from './alertness';
import {
  EyewearAnalyzer,
  probeEyeRegionOptics,
  type EyewearAnalysis,
} from './eyewear-analyzer';
import type { DriverAlertState } from '@/types/domain';

export type CameraStatus =
  | 'initializing'
  | 'active'
  | 'denied'
  | 'disconnected'
  | 'unavailable'
  | 'stopped';

export interface CVSnapshot {
  cameraStatus: CameraStatus;
  cameraError: string | null;
  modelReady: boolean;
  modelError: string | null;
  fps: number;
  faceDetected: boolean;
  calibration: CalibrationStatus;
  metrics: TrackedCVMetrics;
  eyewear: EyewearAnalysis;
  alertness: number;
  state: DriverAlertState;
}

const INITIAL_EYEWEAR: EyewearAnalysis = {
  status: 'none',
  signalMode: 'full_ocular',
  signalConfidencePct: 98,
  eyeToFaceLuminanceRatio: 1,
  activeSignals: {
    eyes: true,
    mouthMAR: true,
    headPose3D: true,
    gaze: true,
  },
  advisory: null,
};

const DEFAULT_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

const INITIAL_METRICS: TrackedCVMetrics = {
  ear: 0,
  mar: 0,
  perclos: 0,
  pitchDelta: 0,
  yawDelta: 0,
  eyesClosed: false,
  currentClosureSeconds: 0,
  closureKind: 'none',
  sleepingEyeOverride: false,
  avgClosure30Seconds: 0,
  yawnCountLast5min: 0,
  nodCountLast2min: 0,
  fractionLast30sLookingAwayOrNoFace: 0,
  isLookingAway: false,
  gazeDirection: 'forward',
  noFaceSeconds: 0,
  noFaceDistracted: false,
  noFaceDrowsy: false,
  newEvents: [],
};

function drawMeshOverlay(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement,
  landmarks: NormalizedLandmark[],
  showMesh: boolean
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
  }

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!showMesh || landmarks.length === 0) return;

  const w = canvas.width;
  const h = canvas.height;

  // Draw subtle landmark dots
  ctx.fillStyle = 'rgba(34, 211, 238, 0.45)';
  for (let i = 0; i < landmarks.length; i += 2) {
    const pt = landmarks[i];
    ctx.beginPath();
    ctx.arc(pt.x * w, pt.y * h, 1.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Highlight left & right eye contours
  const drawLoop = (indices: readonly number[], color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    indices.forEach((idx, i) => {
      const pt = landmarks[idx];
      if (!pt) return;
      const x = pt.x * w;
      const y = pt.y * h;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.stroke();
  };

  drawLoop(LEFT_EYE_INDICES, '#22D3EE');
  drawLoop(RIGHT_EYE_INDICES, '#22D3EE');

  // Highlight mouth reference segments
  ctx.strokeStyle = '#34D399';
  ctx.lineWidth = 1.4;
  for (const [aIdx, bIdx] of [...MOUTH_VERTICAL_PAIRS, MOUTH_CORNERS]) {
    const a = landmarks[aIdx];
    const b = landmarks[bIdx];
    if (!a || !b) continue;
    ctx.beginPath();
    ctx.moveTo(a.x * w, a.y * h);
    ctx.lineTo(b.x * w, b.y * h);
    ctx.stroke();
  }
}

export function useFaceLandmarker(options: {
  enabled: boolean;
  showMesh: boolean;
  defaultEarThreshold: number;
  debugForceDrowsy: boolean;
  onCVEvents?: (events: TrackedCVMetrics['newEvents']) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const landmarkerRef = useRef<FaceLandmarker | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const calibrationRef = useRef(new CalibrationSession());
  const trackerRef = useRef(new DriverMetricsTracker());
  const alertnessRef = useRef(new AlertnessEngine());
  const eyewearRef = useRef(new EyewearAnalyzer());
  const scratchCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const showMeshRef = useRef(options.showMesh);
  showMeshRef.current = options.showMesh;

  const debugForceRef = useRef(options.debugForceDrowsy);
  debugForceRef.current = options.debugForceDrowsy;

  const defaultEarRef = useRef(options.defaultEarThreshold);
  defaultEarRef.current = options.defaultEarThreshold;

  const onEventsRef = useRef(options.onCVEvents);
  onEventsRef.current = options.onCVEvents;

  const [snapshot, setSnapshot] = useState<CVSnapshot>({
    cameraStatus: 'initializing',
    cameraError: null,
    modelReady: false,
    modelError: null,
    fps: 0,
    faceDetected: false,
    calibration: calibrationRef.current.getStatus(),
    metrics: INITIAL_METRICS,
    eyewear: INITIAL_EYEWEAR,
    alertness: 100,
    state: 'ALERT',
  });

  const startCalibration = useCallback(() => {
    calibrationRef.current.start(performance.now());
    setSnapshot((prev) => ({
      ...prev,
      calibration: calibrationRef.current.getStatus(),
    }));
  }, []);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (overlayRef.current) {
      const ctx = overlayRef.current.getContext('2d');
      ctx?.clearRect(0, 0, overlayRef.current.width, overlayRef.current.height);
    }
    setSnapshot((prev) => ({
      ...prev,
      cameraStatus: 'stopped',
      fps: 0,
      faceDetected: false,
    }));
  }, []);

  const restartCamera = useCallback(async () => {
    stopCamera();
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setSnapshot((prev) => ({
        ...prev,
        cameraStatus: 'unavailable',
        cameraError: 'Camera API is unavailable in this browser context.',
      }));
      return;
    }

    setSnapshot((prev) => ({
      ...prev,
      cameraStatus: 'initializing',
      cameraError: null,
    }));

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: 'user',
        },
        audio: false,
      });

      streamRef.current = stream;
      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => {
          setSnapshot((prev) => ({
            ...prev,
            cameraStatus: 'disconnected',
            cameraError: 'Camera disconnected during monitoring.',
          }));
        };
      }

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }

      setSnapshot((prev) => ({
        ...prev,
        cameraStatus: 'active',
        cameraError: null,
      }));
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      const denied = name === 'NotAllowedError' || name === 'PermissionDeniedError';
      setSnapshot((prev) => ({
        ...prev,
        cameraStatus: denied ? 'denied' : 'unavailable',
        cameraError: denied
          ? 'Camera permission was denied. Enable camera access to run local alertness monitoring.'
          : err instanceof Error
            ? err.message
            : 'Unable to access camera.',
      }));
    }
  }, [stopCamera]);

  // Initialize MediaPipe FaceLandmarker once on mount
  useEffect(() => {
    let cancelled = false;

    async function initModel() {
      try {
        const vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
        const landmarker = await FaceLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: DEFAULT_MODEL_URL,
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numFaces: 1,
          outputFacialTransformationMatrixes: true,
          outputFaceBlendshapes: false,
        });

        if (cancelled) {
          landmarker.close();
          return;
        }

        landmarkerRef.current = landmarker;
        setSnapshot((prev) => ({ ...prev, modelReady: true, modelError: null }));
      } catch (gpuErr) {
        // Fallback to CPU delegate if WebGL/GPU fails
        try {
          const vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
          const landmarker = await FaceLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: DEFAULT_MODEL_URL,
              delegate: 'CPU',
            },
            runningMode: 'VIDEO',
            numFaces: 1,
            outputFacialTransformationMatrixes: true,
            outputFaceBlendshapes: false,
          });
          if (cancelled) {
            landmarker.close();
            return;
          }
          landmarkerRef.current = landmarker;
          setSnapshot((prev) => ({ ...prev, modelReady: true, modelError: null }));
        } catch (cpuErr) {
          if (!cancelled) {
            const msg =
              cpuErr instanceof Error
                ? cpuErr.message
                : gpuErr instanceof Error
                  ? gpuErr.message
                  : 'Failed to load MediaPipe Face Landmarker';
            setSnapshot((prev) => ({ ...prev, modelReady: false, modelError: msg }));
          }
        }
      }
    }

    void initModel();

    return () => {
      cancelled = true;
      if (landmarkerRef.current) {
        landmarkerRef.current.close();
        landmarkerRef.current = null;
      }
    };
  }, []);

  // Handle tab suspension cleanly
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden) {
        trackerRef.current.handleVisibilityPause();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  // Manage camera & detection loop
  useEffect(() => {
    if (!options.enabled) {
      stopCamera();
      return;
    }

    void restartCamera();

    let lastInferMs = 0;
    let lastVideoTime = -1;
    let fpsCounter = 0;
    let fpsWindowStart = performance.now();
    let currentFps = 0;
    let lastUiUpdateMs = 0;

    const TARGET_INTERVAL_MS = 55; // ~18 FPS throttle for efficiency

    const tick = (nowMs: number) => {
      rafRef.current = requestAnimationFrame(tick);

      const video = videoRef.current;
      const landmarker = landmarkerRef.current;

      // Support dev-only simulated drowsiness even when camera/model is denied or absent
      if (debugForceRef.current) {
        if (nowMs - lastUiUpdateMs >= 200) {
          lastUiUpdateMs = nowMs;
          const metrics = trackerRef.current.update({
            nowMs,
            faceDetected: true,
            avgEAR: 0.14,
            mar: 0.35,
            pitch: 18,
            yaw: 0,
            earClosedThreshold: defaultEarRef.current,
            baselinePitch: 0,
            baselineYaw: 0,
          });
          const alertStep = alertnessRef.current.step(nowMs, {
            perclos: 0.35,
            avgClosure30: 0.55,
            yawnCountLast5min: 2,
            nodCountLast2min: 1,
            fractionLast30sLookingAwayOrNoFace: 0.1,
            debugForceDrowsy: true,
          });
          setSnapshot((prev) => ({
            ...prev,
            metrics,
            alertness: alertStep.alertness,
            state: alertStep.state,
          }));
        }
        return;
      }

      if (!video || !landmarker || video.readyState < 2 || video.paused) {
        return;
      }

      if (nowMs - lastInferMs < TARGET_INTERVAL_MS) {
        return;
      }
      if (video.currentTime === lastVideoTime) {
        return;
      }
      lastInferMs = nowMs;
      lastVideoTime = video.currentTime;

      const result = landmarker.detectForVideo(video, nowMs);
      fpsCounter += 1;
      if (nowMs - fpsWindowStart >= 1000) {
        currentFps = Math.round((fpsCounter * 1000) / (nowMs - fpsWindowStart));
        fpsCounter = 0;
        fpsWindowStart = nowMs;
      }

      const landmarks = result.faceLandmarks?.[0] ?? [];
      const faceDetected = landmarks.length > 0;
      const matrix = result.facialTransformationMatrixes?.[0]?.data;

      if (overlayRef.current) {
        drawMeshOverlay(overlayRef.current, video, landmarks, showMeshRef.current);
      }

      const { leftEAR, rightEAR, avgEAR } = faceDetected
        ? computeBothEAR(landmarks)
        : { leftEAR: 0, rightEAR: 0, avgEAR: 0 };
      const mar = faceDetected ? computeMAR(landmarks) : 0;
      const pose =
        faceDetected && matrix
          ? extractHeadPoseDegrees(matrix)
          : { pitch: 0, yaw: 0, roll: 0 };

      if (!scratchCanvasRef.current && typeof document !== 'undefined') {
        scratchCanvasRef.current = document.createElement('canvas');
      }
      const optics =
        faceDetected && scratchCanvasRef.current
          ? probeEyeRegionOptics(video, landmarks, scratchCanvasRef.current)
          : null;
      const eyewear = eyewearRef.current.update({
        faceDetected,
        optics,
        leftEAR,
        rightEAR,
      });

      const calStatus = calibrationRef.current.addSample(nowMs, {
        faceDetected,
        avgEAR,
        pitch: pose.pitch,
        yaw: pose.yaw,
      });

      const earThreshold =
        calStatus.baseline?.earClosedThreshold ?? defaultEarRef.current;
      const baselinePitch = calStatus.baseline?.baselinePitch ?? 0;
      const baselineYaw = calStatus.baseline?.baselineYaw ?? 0;

      const metrics = trackerRef.current.update({
        nowMs,
        faceDetected,
        avgEAR,
        mar,
        pitch: pose.pitch,
        yaw: pose.yaw,
        earClosedThreshold: earThreshold,
        baselinePitch,
        baselineYaw,
      });

      if (metrics.newEvents.length > 0 && onEventsRef.current) {
        onEventsRef.current(metrics.newEvents);
      }

      const alertStep = alertnessRef.current.step(nowMs, {
        perclos: metrics.perclos,
        avgClosure30: metrics.avgClosure30Seconds,
        yawnCountLast5min: metrics.yawnCountLast5min,
        nodCountLast2min: metrics.nodCountLast2min,
        fractionLast30sLookingAwayOrNoFace: metrics.fractionLast30sLookingAwayOrNoFace,
        sleepingEyeOverride: metrics.sleepingEyeOverride,
        noFaceDistracted: metrics.noFaceDistracted,
        noFaceDrowsy: metrics.noFaceDrowsy,
        eyewearStatus: eyewear.status,
      });

      if (nowMs - lastUiUpdateMs >= 150) {
        lastUiUpdateMs = nowMs;
        setSnapshot((prev) => ({
          ...prev,
          fps: currentFps,
          faceDetected,
          calibration: calStatus,
          metrics,
          eyewear,
          alertness: alertStep.alertness,
          state: alertStep.state,
        }));
      }
    };

    rafRef.current = requestAnimationFrame(tick);

    return () => {
      stopCamera();
    };
  }, [options.enabled, restartCamera, stopCamera]);

  return {
    videoRef,
    overlayRef,
    snapshot,
    startCalibration,
    restartCamera,
    stopCamera,
  };
}
