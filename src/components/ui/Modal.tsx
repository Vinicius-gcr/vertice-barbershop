'use client';

import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';

const SIZE_CLASS: Record<string, string> = {
  sm: 'sm:max-w-md',
  md: 'sm:max-w-lg',
  lg: 'sm:max-w-2xl',
  xl: 'sm:max-w-4xl',
};

type ModalProps = {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  tone?: 'light' | 'dark';
  hideClose?: boolean;
};

export function Modal({ open, onClose, title, description, children, footer, size = 'md', tone = 'light', hideClose = false }: ModalProps) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKeyDown);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;

  const dark = tone === 'dark';

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center sm:items-center sm:p-6" role="presentation">
      <button
        type="button"
        aria-label="Fechar"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-ink/70 backdrop-blur-[3px]"
      />
      <div
        role="dialog"
        aria-modal="true"
        className={`relative flex max-h-[94svh] w-full flex-col overflow-hidden rounded-t-[26px] shadow-2xl sm:rounded-[26px] ${SIZE_CLASS[size]} ${
          dark ? 'bg-graphite text-paper' : 'bg-paper text-ink'
        }`}
      >
        <div className={`flex items-start justify-between gap-4 border-b px-6 pb-4 pt-6 ${dark ? 'border-white/10' : 'border-ink/10'}`}>
          <div className="min-w-0">
            <h2 className="text-[20px] font-semibold tracking-[-0.03em]">{title}</h2>
            {description ? (
              <p className={`mt-1 text-[13px] leading-relaxed ${dark ? 'text-white/55' : 'text-ink/55'}`}>{description}</p>
            ) : null}
          </div>
          {!hideClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar janela"
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors ${
                dark ? 'border-white/15 text-white/70 hover:border-white/40 hover:text-white' : 'border-ink/12 text-ink/60 hover:border-ink/35 hover:text-ink'
              }`}
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer ? (
          <div className={`flex flex-col-reverse gap-2.5 border-t px-6 py-4 sm:flex-row sm:justify-end ${dark ? 'border-white/10 bg-graphite' : 'border-ink/10 bg-bone/50'}`}>
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}
