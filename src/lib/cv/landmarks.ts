export interface LandmarkPoint {
  x: number;
  y: number;
  z?: number;
}

export interface HeadPoseDegrees {
  pitch: number; // + = nodding/looking down, - = looking up
  yaw: number;   // + = turned right, - = turned left
  roll: number;
}

// Exact MediaPipe Face Mesh landmark indices per VIGIL specification
export const LEFT_EYE_INDICES = [362, 385, 387, 263, 373, 380] as const;
export const RIGHT_EYE_INDICES = [33, 160, 158, 133, 153, 144] as const;

export const MOUTH_VERTICAL_PAIRS: ReadonlyArray<readonly [number, number]> = [
  [81, 178],
  [13, 14],
  [311, 402],
];
export const MOUTH_CORNERS: readonly [number, number] = [78, 308];

export function euclideanDistance2D(a: LandmarkPoint, b: LandmarkPoint): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * Computes Eye Aspect Ratio (EAR) for 6 eye landmarks [p1, p2, p3, p4, p5, p6]:
 * EAR = (distance(p2, p6) + distance(p3, p5)) / (2 * distance(p1, p4))
 */
export function computeEAR(
  landmarks: readonly LandmarkPoint[],
  indices: readonly [number, number, number, number, number, number]
): number {
  const [i1, i2, i3, i4, i5, i6] = indices;
  const p1 = landmarks[i1];
  const p2 = landmarks[i2];
  const p3 = landmarks[i3];
  const p4 = landmarks[i4];
  const p5 = landmarks[i5];
  const p6 = landmarks[i6];

  if (!p1 || !p2 || !p3 || !p4 || !p5 || !p6) {
    return 0;
  }

  const horizontal = euclideanDistance2D(p1, p4);
  if (horizontal <= 1e-6) {
    return 0;
  }

  const vertical1 = euclideanDistance2D(p2, p6);
  const vertical2 = euclideanDistance2D(p3, p5);
  return (vertical1 + vertical2) / (2 * horizontal);
}

export function computeBothEAR(landmarks: readonly LandmarkPoint[]): {
  leftEAR: number;
  rightEAR: number;
  avgEAR: number;
} {
  const leftEAR = computeEAR(landmarks, LEFT_EYE_INDICES);
  const rightEAR = computeEAR(landmarks, RIGHT_EYE_INDICES);
  return {
    leftEAR,
    rightEAR,
    avgEAR: (leftEAR + rightEAR) / 2,
  };
}

/**
 * Computes Mouth Aspect Ratio (MAR):
 * MAR = (d(81,178) + d(13,14) + d(311,402)) / (3 * d(78,308))
 */
export function computeMAR(landmarks: readonly LandmarkPoint[]): number {
  const [cLeftIdx, cRightIdx] = MOUTH_CORNERS;
  const cLeft = landmarks[cLeftIdx];
  const cRight = landmarks[cRightIdx];
  if (!cLeft || !cRight) return 0;

  const horizontal = euclideanDistance2D(cLeft, cRight);
  if (horizontal <= 1e-6) return 0;

  let verticalSum = 0;
  for (const [topIdx, botIdx] of MOUTH_VERTICAL_PAIRS) {
    const top = landmarks[topIdx];
    const bot = landmarks[botIdx];
    if (!top || !bot) return 0;
    verticalSum += euclideanDistance2D(top, bot);
  }

  return verticalSum / (3 * horizontal);
}

/**
 * Extracts pitch, yaw, and roll (in degrees) from MediaPipe's 4x4 column-major
 * facial transformation matrix (`data` of length 16).
 */
export function extractHeadPoseDegrees(matrixData: ArrayLike<number>): HeadPoseDegrees {
  if (!matrixData || matrixData.length < 16) {
    return { pitch: 0, yaw: 0, roll: 0 };
  }

  // Column-major 4x4 matrix -> R[row][col] = matrixData[col * 4 + row]
  const r00 = matrixData[0];
  const r10 = matrixData[1];
  const r20 = matrixData[2];

  const r21 = matrixData[6];
  const r22 = matrixData[10];

  const r11 = matrixData[5];
  const r12 = matrixData[9];

  const sy = Math.hypot(r00, r10);
  const singular = sy < 1e-6;

  let pitchRad: number;
  let yawRad: number;
  let rollRad: number;

  if (!singular) {
    pitchRad = Math.atan2(r21, r22);
    yawRad = Math.atan2(-r20, sy);
    rollRad = Math.atan2(r10, r00);
  } else {
    pitchRad = Math.atan2(-r12, r11);
    yawRad = Math.atan2(-r20, sy);
    rollRad = 0;
  }

  const radToDeg = 180 / Math.PI;
  return {
    pitch: pitchRad * radToDeg,
    yaw: yawRad * radToDeg,
    roll: rollRad * radToDeg,
  };
}
