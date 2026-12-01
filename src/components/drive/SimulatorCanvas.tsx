'use client';

import { useEffect, useRef } from 'react';
import type { SimulatorControls, SimulatorState } from '@/lib/simulator/engine';

interface SimulatorCanvasProps {
  simState: SimulatorState;
  speedLimitKmh: number;
  disableInput: boolean;
  onControlsChange: (controls: SimulatorControls) => void;
}

export function SimulatorCanvas({
  simState,
  speedLimitKmh,
  disableInput,
  onControlsChange,
}: SimulatorCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const keysRef = useRef<SimulatorControls>({
    accelerate: false,
    brakeOrReverse: false,
    steerLeft: false,
    steerRight: false,
  });

  useEffect(() => {
    const updateKey = (code: string, down: boolean) => {
      const k = keysRef.current;
      let changed = false;
      if (code === 'KeyW' || code === 'ArrowUp') {
        if (k.accelerate !== down) {
          k.accelerate = down;
          changed = true;
        }
      } else if (code === 'KeyS' || code === 'ArrowDown') {
        if (k.brakeOrReverse !== down) {
          k.brakeOrReverse = down;
          changed = true;
        }
      } else if (code === 'KeyA' || code === 'ArrowLeft') {
        if (k.steerLeft !== down) {
          k.steerLeft = down;
          changed = true;
        }
      } else if (code === 'KeyD' || code === 'ArrowRight') {
        if (k.steerRight !== down) {
          k.steerRight = down;
          changed = true;
        }
      }
      if (changed) {
        onControlsChange({ ...k });
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (
        ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(
          e.code
        )
      ) {
        e.preventDefault();
        updateKey(e.code, true);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      updateKey(e.code, false);
    };

    const onBlur = () => {
      keysRef.current = {
        accelerate: false,
        brakeOrReverse: false,
        steerLeft: false,
        steerRight: false,
      };
      onControlsChange({ ...keysRef.current });
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [onControlsChange]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;

    // Background road shoulder
    ctx.fillStyle = '#070B14';
    ctx.fillRect(0, 0, w, h);

    // Asphalt highway
    const roadWidth = Math.min(340, w * 0.68);
    const roadLeft = (w - roadWidth) / 2;
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(roadLeft, 0, roadWidth, h);

    // Road edge glow lines
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.45)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(roadLeft, 0);
    ctx.lineTo(roadLeft, h);
    ctx.moveTo(roadLeft + roadWidth, 0);
    ctx.lineTo(roadLeft + roadWidth, h);
    ctx.stroke();

    // Dashed scrolling center & lane dividers
    const dashPeriod = 80;
    const scrollOffset = ((simState.roadScrollPx % dashPeriod) + dashPeriod) % dashPeriod;
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
    ctx.lineWidth = 2;
    ctx.setLineDash([36, 44]);
    ctx.lineDashOffset = -scrollOffset;

    const lane1X = roadLeft + roadWidth / 3;
    const lane2X = roadLeft + (2 * roadWidth) / 3;
    ctx.beginPath();
    ctx.moveTo(lane1X, -80);
    ctx.lineTo(lane1X, h + 80);
    ctx.moveTo(lane2X, -80);
    ctx.lineTo(lane2X, h + 80);
    ctx.stroke();
    ctx.setLineDash([]);

    // Draw 2D vehicle
    const carX = w / 2 + simState.laneOffset * (roadWidth * 0.36);
    const carY = h * 0.72;
    const carW = 46;
    const carH = 84;

    ctx.save();
    ctx.translate(carX, carY);
    ctx.rotate(simState.headingRad);

    // Subtle underglow
    ctx.shadowColor = simState.hazardLights ? 'rgba(244, 63, 94, 0.5)' : 'rgba(34, 211, 238, 0.35)';
    ctx.shadowBlur = 16;

    // Chassis
    ctx.fillStyle = '#1E293B';
    ctx.strokeStyle = simState.hazardLights ? '#F43F5E' : '#22D3EE';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-carW / 2, -carH / 2, carW, carH, 10);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Windshield
    ctx.fillStyle = 'rgba(34, 211, 238, 0.25)';
    ctx.beginPath();
    ctx.roundRect(-carW / 2 + 6, -carH / 2 + 16, carW - 12, 20, 4);
    ctx.fill();

    // Headlights
    ctx.fillStyle = 'rgba(224, 242, 254, 0.85)';
    ctx.fillRect(-carW / 2 + 6, -carH / 2 + 2, 10, 4);
    ctx.fillRect(carW / 2 - 16, -carH / 2 + 2, 10, 4);

    // Hazard blinkers or brake lights
    const hazardBlink = simState.hazardLights && Math.floor(Date.now() / 320) % 2 === 0;
    if (hazardBlink) {
      ctx.fillStyle = '#FB923C';
      ctx.fillRect(-carW / 2 + 3, -carH / 2 + 2, 8, 6);
      ctx.fillRect(carW / 2 - 11, -carH / 2 + 2, 8, 6);
      ctx.fillRect(-carW / 2 + 3, carH / 2 - 8, 8, 6);
      ctx.fillRect(carW / 2 - 11, carH / 2 - 8, 8, 6);
    } else if (simState.speedKmh < 0 || keysRef.current.brakeOrReverse) {
      ctx.fillStyle = '#F43F5E';
      ctx.fillRect(-carW / 2 + 6, carH / 2 - 5, 11, 4);
      ctx.fillRect(carW / 2 - 17, carH / 2 - 5, 11, 4);
    }

    ctx.restore();
  }, [simState]);

  const setTouchControl = (key: keyof SimulatorControls, value: boolean) => {
    if (disableInput) return;
    keysRef.current[key] = value;
    onControlsChange({ ...keysRef.current });
  };

  const displaySpeed = Math.round(Math.abs(simState.speedKmh));
  const isSpeeding = displaySpeed > speedLimitKmh;
  const isReverse = simState.speedKmh < -0.5;

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-xl border border-white/10 bg-vigil-bg">
        <canvas
          ref={canvasRef}
          width={560}
          height={290}
          className="h-[240px] w-full object-cover sm:h-[270px]"
        />

        {/* HUD Speedometer Overlay */}
        <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-2.5 rounded-lg border border-white/10 bg-vigil-bg/85 px-3 py-2 backdrop-blur-md">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-400">
              {isReverse ? 'REV' : 'SPEED'}
            </div>
            <div
              className={`font-mono text-2xl font-semibold leading-none ${
                isSpeeding ? 'text-vigil-sleeping' : 'text-white'
              }`}
            >
              {displaySpeed}
              <span className="ml-1 text-xs font-normal text-slate-400">km/h</span>
            </div>
          </div>
          <div className="h-7 w-px bg-white/10" />
          <div className="text-right">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">LIMIT</div>
            <div className="font-mono text-sm text-vigil-cyan">{speedLimitKmh}</div>
          </div>
        </div>

        {/* Simulated Coordinates Watermark */}
        <div className="pointer-events-none absolute right-3 top-3 rounded-lg border border-vigil-cyan/25 bg-vigil-bg/85 px-2.5 py-1.5 font-mono text-[11px] text-slate-300 backdrop-blur-md">
          <span className="text-vigil-cyan">SIM COORD</span>{' '}
          {simState.latitude.toFixed(4)}, {simState.longitude.toFixed(4)}
        </div>

        {simState.hazardLights && (
          <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full border border-vigil-sleeping/50 bg-vigil-sleeping/20 px-3 py-1 font-mono text-xs font-semibold text-rose-200">
            HAZARD LIGHTS ACTIVE &middot; INPUT LOCKED
          </div>
        )}
      </div>

      {/* WASD Controls Legend & Touch Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
        <div className="flex items-center gap-2">
          <span>Controls:</span>
          {(['W', 'A', 'S', 'D'] as const).map((k) => (
            <kbd
              key={k}
              className="rounded border border-white/15 bg-vigil-surface px-2 py-0.5 font-mono text-[11px] text-slate-200"
            >
              {k}
            </kbd>
          ))}
          <span className="text-slate-500">(2D simulation only)</span>
        </div>

        <div className="flex items-center gap-1.5 sm:hidden">
          <button
            type="button"
            disabled={disableInput}
            onPointerDown={() => setTouchControl('steerLeft', true)}
            onPointerUp={() => setTouchControl('steerLeft', false)}
            onPointerLeave={() => setTouchControl('steerLeft', false)}
            className="rounded border border-white/15 bg-vigil-surface px-3 py-1.5 font-mono text-xs text-white"
          >
            A
          </button>
          <button
            type="button"
            disabled={disableInput}
            onPointerDown={() => setTouchControl('accelerate', true)}
            onPointerUp={() => setTouchControl('accelerate', false)}
            onPointerLeave={() => setTouchControl('accelerate', false)}
            className="rounded border border-vigil-cyan/40 bg-vigil-cyan/15 px-3 py-1.5 font-mono text-xs text-vigil-cyan"
          >
            W
          </button>
          <button
            type="button"
            disabled={disableInput}
            onPointerDown={() => setTouchControl('brakeOrReverse', true)}
            onPointerUp={() => setTouchControl('brakeOrReverse', false)}
            onPointerLeave={() => setTouchControl('brakeOrReverse', false)}
            className="rounded border border-white/15 bg-vigil-surface px-3 py-1.5 font-mono text-xs text-white"
          >
            S
          </button>
          <button
            type="button"
            disabled={disableInput}
            onPointerDown={() => setTouchControl('steerRight', true)}
            onPointerUp={() => setTouchControl('steerRight', false)}
            onPointerLeave={() => setTouchControl('steerRight', false)}
            className="rounded border border-white/15 bg-vigil-surface px-3 py-1.5 font-mono text-xs text-white"
          >
            D
          </button>
        </div>
      </div>
    </div>
  );
}
