'use client';

import Image from 'next/image';
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Expand, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { GalleryItem } from '@/types';

const RATIOS = ['aspect-[4/5]', 'aspect-square', 'aspect-[4/5]', 'aspect-square', 'aspect-[4/5]', 'aspect-square'];

export function GalleryGrid({ items }: { items: GalleryItem[] }) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const close = useCallback(() => setOpenIndex(null), []);
  const move = useCallback((delta: number) => {
    setOpenIndex((current) => {
      if (current === null || items.length === 0) return current;
      return (current + delta + items.length) % items.length;
    });
  }, [items.length]);

  useEffect(() => {
    if (openIndex === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
      if (event.key === 'ArrowRight') move(1);
      if (event.key === 'ArrowLeft') move(-1);
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKey);
    };
  }, [openIndex, close, move]);

  if (items.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-white/15 px-6 py-14 text-center text-sm text-white/45">
        Ainda não há fotos publicadas.
      </div>
    );
  }

  const active = openIndex !== null ? items[openIndex] : null;

  return (
    <>
      <div className="columns-1 gap-4 sm:columns-2 lg:columns-3 lg:gap-5 [&>*]:mb-4 lg:[&>*]:mb-5">
        {items.map((item, index) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setOpenIndex(index)}
            aria-label={`Ampliar imagem: ${item.title}`}
            className={cn(
              'group relative block w-full break-inside-avoid overflow-hidden rounded-[18px] bg-graphite text-left',
              RATIOS[index % RATIOS.length],
            )}
          >
            <Image
              src={item.imageUrl}
              alt={item.title}
              fill
              sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
              className="object-cover transition-transform duration-[1100ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.045]"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-ink/85 via-ink/0 to-transparent opacity-70 transition-opacity duration-500 group-hover:opacity-100" />
            <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 p-5">
              <div className="translate-y-1 transition-transform duration-500 group-hover:translate-y-0">
                <p className="text-[16px] font-semibold tracking-[-0.02em] text-paper">{item.title}</p>
                <p className="mt-1 line-clamp-1 text-[12px] text-white/55">{item.caption}</p>
              </div>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/20 bg-ink/30 text-paper opacity-0 backdrop-blur transition-all duration-500 group-hover:opacity-100">
                <Expand className="h-3.5 w-3.5" />
              </span>
            </div>
          </button>
        ))}
      </div>

      {active ? (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-ink/95 p-4 backdrop-blur-md sm:p-8"
          role="dialog"
          aria-modal="true"
          aria-label={active.title}
          onClick={close}
        >
          <button
            type="button"
            onClick={close}
            aria-label="Fechar galeria"
            className="absolute right-5 top-5 z-10 flex h-11 w-11 items-center justify-center rounded-full border border-white/20 text-paper transition-colors hover:border-copper-soft hover:text-copper-soft"
          >
            <X className="h-5 w-5" />
          </button>

          <button
            type="button"
            aria-label="Imagem anterior"
            onClick={(event) => { event.stopPropagation(); move(-1); }}
            className="absolute left-3 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-ink/50 text-paper transition-colors hover:border-copper-soft sm:left-7"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Próxima imagem"
            onClick={(event) => { event.stopPropagation(); move(1); }}
            className="absolute right-3 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-ink/50 text-paper transition-colors hover:border-copper-soft sm:right-7"
          >
            <ArrowRight className="h-4 w-4" />
          </button>

          <div className="flex max-h-full w-full max-w-4xl flex-col items-center" onClick={(event) => event.stopPropagation()}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={active.imageUrl} alt={active.title} className="max-h-[74vh] w-auto max-w-full rounded-xl object-contain shadow-2xl" />
            <div className="mt-5 text-center">
              <p className="text-lg font-semibold tracking-[-0.02em] text-paper">{active.title}</p>
              <p className="mt-1 text-[13px] text-white/55">{active.caption}</p>
              <p className="mt-3 text-[10px] uppercase tracking-[0.22em] text-white/30">
                {String((openIndex ?? 0) + 1).padStart(2, '0')} / {String(items.length).padStart(2, '0')}
              </p>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
