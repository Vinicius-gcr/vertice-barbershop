'use client';

import { Star } from 'lucide-react';
import type { LoyaltyTier } from '@/types/expansion';

export const TIER_LABEL: Record<LoyaltyTier, string> = { bronze: 'Bronze', silver: 'Prata', gold: 'Ouro' };

export const TIER_STYLE: Record<LoyaltyTier, { chip: string; bar: string; soft: string }> = {
  bronze: { chip: 'border-amber-700/25 bg-amber-100/70 text-amber-900', bar: 'bg-amber-700', soft: 'bg-amber-700/10 text-amber-900' },
  silver: { chip: 'border-slate-400/50 bg-slate-100 text-slate-700', bar: 'bg-slate-500', soft: 'bg-slate-500/10 text-slate-700' },
  gold: { chip: 'border-copper/45 bg-copper/15 text-copper-deep', bar: 'bg-copper', soft: 'bg-copper/15 text-copper-deep' },
};

export function TierBadge({ tier, className = '' }: { tier: LoyaltyTier; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.1em] ${TIER_STYLE[tier].chip} ${className}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${TIER_STYLE[tier].bar}`} />
      {TIER_LABEL[tier]}
    </span>
  );
}

export function Stars({ value, className = 'h-3.5 w-3.5' }: { value: number; className?: string }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${value} de 5 estrelas`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          className={`${className} ${n <= Math.round(value) ? 'fill-copper text-copper' : 'text-ink/20'}`}
          strokeWidth={1.8}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

export function StarsInput({
  value,
  onChange,
  label,
  size = 'md',
}: {
  value: number;
  onChange: (value: number) => void;
  label: string;
  size?: 'md' | 'lg';
}) {
  const icon = size === 'lg' ? 'h-7 w-7' : 'h-6 w-6';
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex items-center gap-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${n} ${n === 1 ? 'estrela' : 'estrelas'}`}
          onClick={() => onChange(n)}
          className="rounded-lg p-0.5 transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-copper"
        >
          <Star className={`${icon} transition-colors ${n <= value ? 'fill-copper text-copper' : 'text-ink/25 hover:text-copper/60'}`} strokeWidth={1.7} />
        </button>
      ))}
    </div>
  );
}

export const REWARD_TYPE_LABEL: Record<string, string> = {
  fixed: 'Desconto em dinheiro',
  percent: 'Desconto percentual',
  free_service: 'Serviço gratuito',
};
