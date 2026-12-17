'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';
import { ArrowUpRight, Clock } from 'lucide-react';
import { formatBRL, formatDuration } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Service } from '@/types';

export function ServiceShowcase({ services }: { services: Service[] }) {
  const [active, setActive] = useState(0);
  if (services.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-ink/15 px-6 py-12 text-center text-sm text-ink/50">
        Nenhum serviço cadastrado ainda.
      </div>
    );
  }
  const current = services[Math.min(active, services.length - 1)];

  return (
    <div className="grid gap-10 lg:grid-cols-[1.15fr_0.85fr] lg:gap-16">
      <div className="border-t border-ink/10">
        {services.map((service, index) => (
          <Link
            key={service.id}
            href={`/agendar?servico=${service.slug}`}
            onMouseEnter={() => setActive(index)}
            onFocus={() => setActive(index)}
            className={cn(
              'group grid grid-cols-[30px_1fr_auto] items-center gap-4 border-b border-ink/10 py-5 transition-colors duration-300 sm:grid-cols-[42px_1fr_auto_auto] sm:gap-6 sm:py-6',
              active === index ? 'text-ink' : 'text-ink/75 hover:text-ink',
            )}
          >
            <span className={cn('text-[10px] font-bold tracking-[0.18em] transition-colors', active === index ? 'text-copper' : 'text-ink/30')}>
              {String(index + 1).padStart(2, '0')}
            </span>
            <span className="min-w-0">
              <span className="flex items-baseline gap-3">
                <span className="text-[19px] font-semibold tracking-[-0.025em] sm:text-[22px]">{service.name}</span>
              </span>
              <span className="mt-1.5 hidden line-clamp-1 text-[13px] leading-relaxed text-ink/50 sm:block">{service.description}</span>
              <span className="mt-1.5 flex items-center gap-3 text-[12px] text-ink/45 sm:hidden">
                <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" /> {formatDuration(service.durationMin)}</span>
                <span className="font-semibold text-ink/70">{formatBRL(service.priceCents)}</span>
              </span>
            </span>
            <span className="hidden items-center gap-2 text-[12px] text-ink/45 sm:flex">
              <Clock className="h-3.5 w-3.5" strokeWidth={1.7} />
              {formatDuration(service.durationMin)}
            </span>
            <span className="flex items-center gap-5">
              <span className="hidden text-[14px] font-semibold tabular-nums sm:block">{formatBRL(service.priceCents)}</span>
              <span className={cn(
                'flex h-9 w-9 items-center justify-center rounded-full border transition-all duration-300',
                active === index ? 'border-copper bg-copper text-ink' : 'border-ink/15 text-ink/50 group-hover:border-ink/40 group-hover:text-ink',
              )}>
                <ArrowUpRight className="h-4 w-4" strokeWidth={1.8} />
              </span>
            </span>
          </Link>
        ))}
      </div>

      <div className="relative hidden lg:block">
        <div className="sticky top-28">
          <div className="relative aspect-[4/5] overflow-hidden rounded-[22px] bg-graphite">
            {services.map((service, index) => (
              <Image
                key={service.id}
                src={service.imageUrl || '/images/gallery-classic.jpg'}
                alt={service.name}
                fill
                sizes="(min-width: 1024px) 38vw, 100vw"
                className={cn(
                  'object-cover transition-all duration-[900ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
                  active === index ? 'scale-100 opacity-100' : 'scale-[1.04] opacity-0',
                )}
              />
            ))}
            <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/25 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 p-7 text-paper">
              <div className="flex items-end justify-between gap-4">
                <div>
                  <p className="kicker text-copper-soft">Selecionado</p>
                  <h3 className="mt-3 text-3xl font-semibold tracking-[-0.04em]">{current.name}</h3>
                  <p className="mt-3 line-clamp-2 max-w-sm text-[13px] leading-relaxed text-white/60">{current.description}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-[10px] uppercase tracking-[0.18em] text-white/40">A partir de</p>
                  <p className="mt-1 text-xl font-semibold tabular-nums">{formatBRL(current.priceCents)}</p>
                </div>
              </div>
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between text-[11px] text-ink/40">
            <span>{String(active + 1).padStart(2, '0')} / {String(services.length).padStart(2, '0')}</span>
            <span>Passe o mouse para ver</span>
          </div>
        </div>
      </div>
    </div>
  );
}
