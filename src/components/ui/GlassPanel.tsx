import type { ReactNode } from 'react';

interface GlassPanelProps {
  children: ReactNode;
  className?: string;
  glow?: boolean;
}

export function GlassPanel({ children, className = '', glow = false }: GlassPanelProps) {
  return (
    <div
      className={`rounded-xl border border-white/10 bg-white/[0.04] backdrop-blur-md ${
        glow ? 'shadow-vigil-glow border-vigil-cyan/25' : ''
      } ${className}`}
    >
      {children}
    </div>
  );
}
