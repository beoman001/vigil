import Link from 'next/link';
import { ShieldCheck } from 'lucide-react';

interface VigilLogoProps {
  href?: string;
  subtitle?: string;
  size?: 'sm' | 'md' | 'lg';
}

export function VigilLogo({ href = '/', subtitle, size = 'md' }: VigilLogoProps) {
  const iconSize = size === 'sm' ? 'h-5 w-5' : size === 'lg' ? 'h-8 w-8' : 'h-6 w-6';
  const textSize = size === 'sm' ? 'text-base' : size === 'lg' ? 'text-2xl' : 'text-lg';

  const inner = (
    <div className="inline-flex items-center gap-2.5 group">
      <div className="relative flex items-center justify-center rounded-lg border border-vigil-cyan/30 bg-vigil-cyan/10 p-1.5 shadow-vigil-glow transition-colors group-hover:border-vigil-cyan/60">
        <ShieldCheck className={`${iconSize} text-vigil-cyan`} strokeWidth={1.8} />
      </div>
      <div className="flex flex-col leading-none">
        <span className={`${textSize} font-semibold tracking-[0.18em] text-white`}>
          VIGIL
        </span>
        {subtitle && (
          <span className="mt-1 text-[10px] font-medium uppercase tracking-[0.16em] text-slate-400">
            {subtitle}
          </span>
        )}
      </div>
    </div>
  );

  if (!href) return inner;
  return (
    <Link href={href} className="focus:outline-none focus-visible:ring-2 focus-visible:ring-vigil-cyan rounded-lg">
      {inner}
    </Link>
  );
}
