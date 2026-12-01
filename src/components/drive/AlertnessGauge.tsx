'use client';

import type { DriverAlertState } from '@/types/domain';
import { StateBadge } from '@/components/ui/StateBadge';

interface AlertnessGaugeProps {
  score: number;
  state: DriverAlertState;
  ear: number;
  mar: number;
  perclos: number;
  pitchDelta: number;
  yawDelta: number;
  sessionDurationSeconds: number;
}

const STATE_STROKE: Record<DriverAlertState, string> = {
  ALERT: '#34D399',
  DISTRACTED: '#FBBF24',
  DROWSY: '#FB923C',
  SLEEPING: '#F43F5E',
};

function formatDuration(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function AlertnessGauge({
  score,
  state,
  ear,
  mar,
  perclos,
  pitchDelta,
  yawDelta,
  sessionDurationSeconds,
}: AlertnessGaugeProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const radius = 68;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (clamped / 100) * circumference;
  const color = STATE_STROKE[state];

  return (
    <div className="flex flex-col items-center">
      <div className="relative flex h-44 w-44 items-center justify-center">
        <svg className="h-44 w-44 -rotate-90 transform" viewBox="0 0 160 160">
          <circle
            cx="80"
            cy="80"
            r={radius}
            fill="none"
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="10"
          />
          <circle
            cx="80"
            cy="80"
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth="10"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            className="transition-all duration-300 ease-out"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-mono text-4xl font-semibold tracking-tight text-white">
            {clamped}
          </span>
          <span className="mt-0.5 text-[10px] uppercase tracking-[0.2em] text-slate-400">
            Alertness
          </span>
        </div>
      </div>

      <div className="mt-2">
        <StateBadge state={state} />
      </div>

      <div className="mt-5 grid w-full grid-cols-3 gap-2.5 text-center">
        <div className="rounded-lg border border-white/10 bg-vigil-surface/80 px-2.5 py-2">
          <div className="text-[10px] uppercase tracking-wider text-slate-400">EAR</div>
          <div className="mt-0.5 font-mono text-sm text-white">{ear.toFixed(3)}</div>
        </div>
        <div className="rounded-lg border border-white/10 bg-vigil-surface/80 px-2.5 py-2">
          <div className="text-[10px] uppercase tracking-wider text-slate-400">MAR</div>
          <div className="mt-0.5 font-mono text-sm text-white">{mar.toFixed(3)}</div>
        </div>
        <div className="rounded-lg border border-white/10 bg-vigil-surface/80 px-2.5 py-2">
          <div className="text-[10px] uppercase tracking-wider text-slate-400">PERCLOS</div>
          <div className="mt-0.5 font-mono text-sm text-white">
            {(perclos * 100).toFixed(1)}%
          </div>
        </div>
        <div className="rounded-lg border border-white/10 bg-vigil-surface/80 px-2.5 py-2">
          <div className="text-[10px] uppercase tracking-wider text-slate-400">Pitch</div>
          <div className="mt-0.5 font-mono text-sm text-white">
            {pitchDelta >= 0 ? `+${pitchDelta.toFixed(1)}` : pitchDelta.toFixed(1)}&deg;
          </div>
        </div>
        <div className="rounded-lg border border-white/10 bg-vigil-surface/80 px-2.5 py-2">
          <div className="text-[10px] uppercase tracking-wider text-slate-400">Yaw</div>
          <div className="mt-0.5 font-mono text-sm text-white">
            {yawDelta >= 0 ? `+${yawDelta.toFixed(1)}` : yawDelta.toFixed(1)}&deg;
          </div>
        </div>
        <div className="rounded-lg border border-white/10 bg-vigil-surface/80 px-2.5 py-2">
          <div className="text-[10px] uppercase tracking-wider text-slate-400">Session</div>
          <div className="mt-0.5 font-mono text-sm text-vigil-cyan">
            {formatDuration(sessionDurationSeconds)}
          </div>
        </div>
      </div>
    </div>
  );
}
