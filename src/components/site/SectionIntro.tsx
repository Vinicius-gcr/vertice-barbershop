import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

type Props = {
  index: string;
  label: string;
  title: ReactNode;
  description?: ReactNode;
  tone?: 'light' | 'dark';
  className?: string;
  action?: ReactNode;
};

export function SectionIntro({ index, label, title, description, tone = 'light', className, action }: Props) {
  const isDark = tone === 'dark';
  return (
    <div className={cn('flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between', className)}>
      <div className="max-w-3xl">
        <div className="flex items-center gap-3">
          <span className="kicker text-copper">{index}</span>
          <span className={cn('h-px w-7', isDark ? 'bg-white/20' : 'bg-ink/15')} />
          <span className={cn('kicker', isDark ? 'text-white/45' : 'text-ink/45')}>{label}</span>
        </div>
        <h2
          className={cn(
            'mt-6 text-[clamp(2.15rem,4.6vw,4.15rem)] font-semibold tracking-[-0.045em] leading-[1.02] text-balance',
            isDark ? 'text-paper' : 'text-ink',
          )}
        >
          {title}
        </h2>
        {description ? (
          <p className={cn('mt-6 max-w-xl text-[14.5px] leading-relaxed', isDark ? 'text-white/55' : 'text-ink/55')}>
            {description}
          </p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
