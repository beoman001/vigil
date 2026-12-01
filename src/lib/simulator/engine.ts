export interface SimulatorControls {
  accelerate: boolean; // W
  brakeOrReverse: boolean; // S
  steerLeft: boolean; // A
  steerRight: boolean; // D
}

export interface SimulatorState {
  speedKmh: number; // -20 .. 120 (negative = reverse)
  laneOffset: number; // -1 .. 1 (-1 left lane edge, 0 center, +1 right lane edge)
  headingRad: number; // small visual yaw angle
  roadScrollPx: number;
  distanceKm: number;
  maxSpeedKmh: number;
  hazardLights: boolean;
  latitude: number;
  longitude: number;
  harshBrakesCount: number;
}

export interface SimulatorStepOptions {
  dtSeconds: number;
  controls: SimulatorControls;
  disableInput: boolean;
  autoDecelerateKmhPerSec: number;
  forceHazards: boolean;
}

export const DEFAULT_SIM_START_LAT = 37.7749;
export const DEFAULT_SIM_START_LNG = -122.4194;

export function createInitialSimulatorState(
  startLat = DEFAULT_SIM_START_LAT,
  startLng = DEFAULT_SIM_START_LNG
): SimulatorState {
  return {
    speedKmh: 0,
    laneOffset: 0,
    headingRad: 0,
    roadScrollPx: 0,
    distanceKm: 0,
    maxSpeedKmh: 0,
    hazardLights: false,
    latitude: startLat,
    longitude: startLng,
    harshBrakesCount: 0,
  };
}

/**
 * Pure simulation step with clamped delta-time (<= 100ms) for consistent physics.
 * Never interacts with any physical vehicle hardware.
 */
export function stepSimulator(
  prev: SimulatorState,
  opts: SimulatorStepOptions
): { next: SimulatorState; harshBrakeTriggered: boolean } {
  const dt = Math.max(0, Math.min(0.1, opts.dtSeconds));
  if (dt === 0) {
    return { next: prev, harshBrakeTriggered: false };
  }

  let speed = prev.speedKmh;
  let harshBrakeTriggered = false;

  if (opts.disableInput) {
    // Sleeping mode: ignore WASD and decelerate smoothly to 0 km/h
    const decel = Math.max(0, opts.autoDecelerateKmhPerSec) * dt;
    if (speed > 0) {
      speed = Math.max(0, speed - decel);
    } else if (speed < 0) {
      speed = Math.min(0, speed + decel);
    }
  } else {
    const accelRate = 28; // km/h per second
    const brakeRate = 48; // km/h per second
    const dragRate = 7;   // natural rolling resistance

    const prevAbsSpeed = Math.abs(speed);

    if (opts.controls.accelerate) {
      speed = Math.min(120, speed + accelRate * dt);
    } else if (opts.controls.brakeOrReverse) {
      if (speed > 0) {
        speed = Math.max(0, speed - brakeRate * dt);
      } else {
        speed = Math.max(-20, speed - 18 * dt);
      }
    } else {
      if (speed > 0) {
        speed = Math.max(0, speed - dragRate * dt);
      } else if (speed < 0) {
        speed = Math.min(0, speed + dragRate * dt);
      }
    }

    // Driver-initiated harsh braking (> 8 km/h/s deceleration while moving forward)
    const decelPerSec = (prevAbsSpeed - Math.abs(speed)) / dt;
    if (opts.controls.brakeOrReverse && prev.speedKmh > 10 && decelPerSec > 8) {
      harshBrakeTriggered = true;
    }
  }

  // Steering (only effective while moving)
  let laneOffset = prev.laneOffset;
  let headingRad = prev.headingRad;
  const speedFactor = Math.min(1, Math.abs(speed) / 20);

  if (!opts.disableInput && speedFactor > 0.02) {
    const steerInput =
      (opts.controls.steerRight ? 1 : 0) - (opts.controls.steerLeft ? 1 : 0);
    laneOffset = Math.max(-0.85, Math.min(0.85, laneOffset + steerInput * 1.15 * speedFactor * dt));
    const targetHeading = steerInput * 0.14 * speedFactor;
    headingRad = headingRad + (targetHeading - headingRad) * Math.min(1, dt * 8);
  } else {
    headingRad = headingRad * Math.max(0, 1 - dt * 6);
  }

  const absSpeed = Math.abs(speed);
  const deltaKm = (absSpeed / 3600) * dt;
  const roadScrollPx = (prev.roadScrollPx + speed * 4.2 * dt) % 80;

  // Virtual GPS coordinate propagation (1 deg lat ~ 111.32 km)
  const bearingRad = headingRad; // north = 0 + steering offset
  const signedDeltaKm = (speed / 3600) * dt;
  const dLat = (signedDeltaKm * Math.cos(bearingRad)) / 111.32;
  const cosLat = Math.max(0.2, Math.cos((prev.latitude * Math.PI) / 180));
  const dLng = (signedDeltaKm * Math.sin(bearingRad)) / (111.32 * cosLat);

  return {
    next: {
      speedKmh: speed,
      laneOffset,
      headingRad,
      roadScrollPx,
      distanceKm: prev.distanceKm + deltaKm,
      maxSpeedKmh: Math.max(prev.maxSpeedKmh, absSpeed),
      hazardLights: opts.forceHazards,
      latitude: prev.latitude + dLat,
      longitude: prev.longitude + dLng,
      harshBrakesCount: prev.harshBrakesCount + (harshBrakeTriggered ? 1 : 0),
    },
    harshBrakeTriggered,
  };
}
