import type { DriverAlertState, SafetyTier } from '@/types/domain';

const STATE_STYLES: Record<DriverAlertState, string> = {
  ALERT: 'border-vigil-alert/35 bg-vigil-alert/15 text-vigil-alert',
  DISTRACTED: 'border-vigil-distracted/35 bg-vigil-distracted/15 text-vigil-distracted',
  DROWSY: 'border-vigil-drowsy/35 bg-vigil-drowsy/15 text-vigil-drowsy',
  SLEEPING: 'border-vigil-sleeping/45 bg-vigil-sleeping/20 text-vigil-sleeping',
};

export function StateBadge({ state }: { state: DriverAlertState }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-xs font-medium tracking-wider ${STATE_STYLES[state]}`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          state === 'ALERT'
            ? 'bg-vigil-alert'
            : state === 'DISTRACTED'
              ? 'bg-vigil-distracted'
              : state === 'DROWSY'
                ? 'bg-vigil-drowsy'
                : 'bg-vigil-sleeping animate-ping'
        }`}
      />
      {state}
    </span>
  );
}

const TIER_STYLES: Record<SafetyTier, string> = {
  Gold: 'border-amber-300/40 bg-amber-400/15 text-amber-200',
  Silver: 'border-slate-300/35 bg-slate-300/15 text-slate-200',
  Standard: 'border-vigil-cyan/35 bg-vigil-cyan/15 text-vigil-cyan',
  'Coaching Needed': 'border-vigil-drowsy/35 bg-vigil-drowsy/15 text-vigil-drowsy',
  'Safety Review': 'border-vigil-sleeping/40 bg-vigil-sleeping/15 text-vigil-sleeping',
  'Insufficient Data': 'border-white/15 bg-white/5 text-slate-400',
};

export function TierBadge({ tier }: { tier: SafetyTier }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${TIER_STYLES[tier]}`}
    >
      {tier}
    </span>
  );
}
