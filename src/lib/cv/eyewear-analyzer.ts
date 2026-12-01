import type { LandmarkPoint } from './landmarks';

export type EyewearStatus = 'none' | 'clear_glasses' | 'sunglasses_detected';

export type SignalAnalysisMode = 'full_ocular' | 'multi_signal_sunglasses';

export interface OpticalEyeProbe {
  eyeMeanLuminance: number;
  faceMeanLuminance: number;
  eyeToFaceLuminanceRatio: number;
  eyeContrastStdDev: number;
  eyePeakLuminance: number;
}

export interface EyewearAnalysis {
  status: EyewearStatus;
  signalMode: SignalAnalysisMode;
  signalConfidencePct: number;
  eyeToFaceLuminanceRatio: number;
  activeSignals: {
    eyes: boolean;
    mouthMAR: boolean;
    headPose3D: boolean;
    gaze: boolean;
  };
  advisory: string | null;
}

function luminance(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function sampleRectStats(
  data: Uint8ClampedArray,
  imgW: number,
  imgH: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): { mean: number; stdDev: number; max: number } {
  const minX = Math.max(0, Math.floor(Math.min(x0, x1)));
  const maxX = Math.min(imgW - 1, Math.ceil(Math.max(x0, x1)));
  const minY = Math.max(0, Math.floor(Math.min(y0, y1)));
  const maxY = Math.min(imgH - 1, Math.ceil(Math.max(y0, y1)));

  let sum = 0;
  let sumSq = 0;
  let count = 0;
  let max = 0;

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const idx = (y * imgW + x) * 4;
      const lum = luminance(data[idx], data[idx + 1], data[idx + 2]);
      sum += lum;
      sumSq += lum * lum;
      if (lum > max) max = lum;
      count += 1;
    }
  }

  if (count === 0) return { mean: 128, stdDev: 20, max: 128 };
  const mean = sum / count;
  const variance = Math.max(0, sumSq / count - mean * mean);
  return { mean, stdDev: Math.sqrt(variance), max };
}

/**
 * Samples local pixel luminance around eyes vs cheek/nose skin on a tiny
 * in-memory canvas. Never persists or uploads any image data.
 */
export function probeEyeRegionOptics(
  video: HTMLVideoElement,
  landmarks: readonly LandmarkPoint[],
  scratchCanvas: HTMLCanvasElement
): OpticalEyeProbe | null {
  if (!video.videoWidth || !video.videoHeight || landmarks.length < 455) {
    return null;
  }

  const w = 160;
  const h = 120;
  if (scratchCanvas.width !== w) scratchCanvas.width = w;
  if (scratchCanvas.height !== h) scratchCanvas.height = h;

  const ctx = scratchCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(video, 0, 0, w, h);
  const frame = ctx.getImageData(0, 0, w, h).data;

  // Left eye outer/inner corners (362, 263) & Right eye (33, 133)
  const lInner = landmarks[362];
  const lOuter = landmarks[263];
  const rOuter = landmarks[33];
  const rInner = landmarks[133];
  const noseTip = landmarks[4] || landmarks[1];
  const chin = landmarks[152];

  if (!lInner || !lOuter || !rOuter || !rInner || !noseTip || !chin) {
    return null;
  }

  const leftStats = sampleRectStats(
    frame,
    w,
    h,
    lInner.x * w,
    lInner.y * h - 6,
    lOuter.x * w,
    lOuter.y * h + 6
  );

  const rightStats = sampleRectStats(
    frame,
    w,
    h,
    rOuter.x * w,
    rOuter.y * h - 6,
    rInner.x * w,
    rInner.y * h + 6
  );

  // Reference lower-face skin patch (between nose tip and upper lip/cheek)
  const faceStats = sampleRectStats(
    frame,
    w,
    h,
    noseTip.x * w - 14,
    noseTip.y * h - 4,
    noseTip.x * w + 14,
    Math.min(h - 1, chin.y * h - 10)
  );

  const eyeMeanLuminance = (leftStats.mean + rightStats.mean) / 2;
  const eyeContrastStdDev = (leftStats.stdDev + rightStats.stdDev) / 2;
  const eyePeakLuminance = Math.max(leftStats.max, rightStats.max);
  const faceMeanLuminance = Math.max(15, faceStats.mean);

  return {
    eyeMeanLuminance,
    faceMeanLuminance,
    eyeToFaceLuminanceRatio: eyeMeanLuminance / faceMeanLuminance,
    eyeContrastStdDev,
    eyePeakLuminance,
  };
}

export class EyewearAnalyzer {
  private ratioHistory: number[] = [];
  private contrastHistory: number[] = [];
  private peakHistory: number[] = [];
  private earDiffHistory: number[] = [];
  private currentStatus: EyewearStatus = 'none';

  reset(): void {
    this.ratioHistory = [];
    this.contrastHistory = [];
    this.peakHistory = [];
    this.earDiffHistory = [];
    this.currentStatus = 'none';
  }

  update(input: {
    faceDetected: boolean;
    optics: OpticalEyeProbe | null;
    leftEAR: number;
    rightEAR: number;
  }): EyewearAnalysis {
    if (!input.faceDetected) {
      return {
        status: this.currentStatus,
        signalMode:
          this.currentStatus === 'sunglasses_detected'
            ? 'multi_signal_sunglasses'
            : 'full_ocular',
        signalConfidencePct: 0,
        eyeToFaceLuminanceRatio: 1,
        activeSignals: {
          eyes: false,
          mouthMAR: false,
          headPose3D: false,
          gaze: false,
        },
        advisory: null,
      };
    }

    const pushTrim = (arr: number[], val: number, maxLen = 25) => {
      arr.push(val);
      if (arr.length > maxLen) arr.shift();
    };

    if (input.optics) {
      pushTrim(this.ratioHistory, input.optics.eyeToFaceLuminanceRatio);
      pushTrim(this.contrastHistory, input.optics.eyeContrastStdDev);
      pushTrim(this.peakHistory, input.optics.eyePeakLuminance);
    }
    pushTrim(this.earDiffHistory, Math.abs(input.leftEAR - input.rightEAR));

    const avg = (arr: number[], fallback: number) =>
      arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : fallback;

    const avgRatio = avg(this.ratioHistory, 0.9);
    const avgContrast = avg(this.contrastHistory, 24);
    const avgPeak = avg(this.peakHistory, 180);
    const avgEarDiff = avg(this.earDiffHistory, 0.02);

    // Dark/tinted cooling glasses lower eye ROI brightness relative to cheek/nose skin
    // or flatten eye contrast / induce asymmetric landmark jitter across tinted lenses.
    if (
      avgRatio < 0.62 ||
      (avgRatio < 0.72 && avgContrast < 16) ||
      avgEarDiff > 0.14
    ) {
      this.currentStatus = 'sunglasses_detected';
    } else if (avgPeak > 238 && avgRatio >= 0.72) {
      this.currentStatus = 'clear_glasses';
    } else if (avgRatio >= 0.68) {
      this.currentStatus = 'none';
    }

    const isSunglasses = this.currentStatus === 'sunglasses_detected';
    const signalConfidencePct = isSunglasses
      ? 72
      : this.currentStatus === 'clear_glasses'
        ? 90
        : 98;

    return {
      status: this.currentStatus,
      signalMode: isSunglasses ? 'multi_signal_sunglasses' : 'full_ocular',
      signalConfidencePct,
      eyeToFaceLuminanceRatio: Math.round(avgRatio * 100) / 100,
      activeSignals: {
        eyes: !isSunglasses,
        mouthMAR: true,
        headPose3D: true,
        gaze: true,
      },
      advisory: isSunglasses
        ? 'Cooling glass / tinted eyewear detected — multi-signal drowsiness analysis active (Head Pose + Yawn MAR + Gaze).'
        : null,
    };
  }
}
